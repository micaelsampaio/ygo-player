import * as THREE from "three";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { YGODuel } from "../YGODuel";
import type { YGOUiElement } from "../../types";
import { isMenuKey, LONG_PRESS_MS, YGOMouseEvents } from "./YGOMouseEvents";

// The node test environment has Event / EventTarget, not the DOM's mouse and keyboard events.
class TestMouseEvent extends Event {
  clientX: number; clientY: number; detail = 1;
  constructor(type: string, init: { clientX?: number; clientY?: number; cancelable?: boolean } = {}) {
    super(type, { cancelable: init.cancelable });
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
  }
}
class TestKeyboardEvent extends Event {
  key: string; shiftKey: boolean; repeat = false;
  constructor(type: string, init: { key: string; shiftKey?: boolean; cancelable?: boolean }) {
    super(type, { cancelable: init.cancelable });
    this.key = init.key;
    this.shiftKey = !!init.shiftKey;
  }
}
const g = globalThis as any;
const hadDom = { MouseEvent: g.MouseEvent, KeyboardEvent: g.KeyboardEvent, document: g.document };
beforeAll(() => {
  g.MouseEvent ??= TestMouseEvent;
  g.KeyboardEvent ??= TestKeyboardEvent;
  g.document ??= new EventTarget();
});
afterAll(() => Object.assign(g, hadDom));

/** The mouse events with the board's raycast replaced: `under` is what lies under the pointer. */
function setup() {
  const events = new YGOMouseEvents({ core: { camera: new THREE.PerspectiveCamera() } } as unknown as YGODuel);
  events.start();
  let under: YGOUiElement | null = null;
  const objects = new Map<YGOUiElement, object>();
  const objectOf = (el: YGOUiElement) => objects.get(el) ?? objects.set(el, { uiElementRef: el, visible: true }).get(el);
  vi.spyOn(events as any, "getIntersectsElements").mockImplementation(() => (under ? [{ object: objectOf(under) }] : []));
  const pile = (): YGOUiElement & { onMouseClick: ReturnType<typeof vi.fn>; onMouseContextMenu: ReturnType<typeof vi.fn> } =>
    ({ gameObject: new THREE.Object3D(), onMouseClick: vi.fn(), onMouseContextMenu: vi.fn() } as any);
  const at = (el: YGOUiElement | null) => { under = el; };
  const ref = events.eventsReference;
  const mouse = (x = 10, y = 10) => new MouseEvent("click", { clientX: x, clientY: y, cancelable: true });
  const click = (x = 10, y = 10) => { const e = mouse(x, y); ref.onMouseDown(e); ref.onClick(e); return e; };
  const contextMenu = (x = 10, y = 10) => { const e = new MouseEvent("contextmenu", { clientX: x, clientY: y, cancelable: true }); ref.onContextMenu({ nativeEvent: e }); return e; };
  const pointer = (type: string, pointerType: string, x = 10, y = 10) => {
    const e = Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerType }) as unknown as PointerEvent;
    const name = { pointerdown: "onPointerDown", pointermove: "onPointerMove", pointerup: "onPointerUp" }[type]!;
    ref[name]({ nativeEvent: e });
  };
  return { events, pile, at, click, contextMenu, pointer, ref };
}

describe("YGOMouseEvents: a pile zone's menu (item 37)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a left click opens the pile, a right click its menu and keeps the browser's menu away", () => {
    const t = setup();
    const ed = t.pile();
    t.at(ed);
    t.click();
    expect(ed.onMouseClick).toHaveBeenCalledTimes(1);
    expect(ed.onMouseContextMenu).not.toHaveBeenCalled();
    const e = t.contextMenu();
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it("a right click anywhere else is left alone: a card, an empty spot, or one a held play's cancel took", () => {
    const t = setup();
    const card = { gameObject: new THREE.Object3D(), onMouseClick: vi.fn() } as YGOUiElement;
    t.at(card);
    expect(t.contextMenu().defaultPrevented).toBe(false);
    t.at(null);
    expect(t.contextMenu().defaultPrevented).toBe(false);
    const ed = t.pile();
    t.at(ed);
    const taken = new MouseEvent("contextmenu", { cancelable: true });
    taken.preventDefault();
    t.ref.onContextMenu({ nativeEvent: taken });
    expect(ed.onMouseContextMenu).not.toHaveBeenCalled();
  });

  it("touch: a tap opens, a long-press opens the menu (and its tap and the browser's own menu don't open it again)", () => {
    const t = setup();
    const ed = t.pile();
    t.at(ed);
    t.pointer("pointerdown", "touch");
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);
    t.pointer("pointerup", "touch");
    t.contextMenu(); // Android's own contextmenu after the long-press
    t.click();
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);
    expect(ed.onMouseClick).not.toHaveBeenCalled();

    // A short tap: no menu, the pile opens.
    t.pointer("pointerdown", "touch");
    vi.advanceTimersByTime(100);
    t.pointer("pointerup", "touch");
    t.click();
    expect(ed.onMouseClick).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);

    // A press that moves (a scroll / drag) is not a long-press; a mouse press never is.
    t.pointer("pointerdown", "touch");
    t.pointer("pointermove", "touch", 40, 40);
    t.pointer("pointerdown", "mouse");
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);
  });

  it("keyboard, on the pile under the pointer: Enter opens it, the menu key / Shift+F10 its menu", () => {
    const t = setup();
    const ed = t.pile();
    t.at(ed);
    t.ref.onMouseMove(new MouseEvent("mousemove", { clientX: 5, clientY: 5 }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(ed.onMouseClick).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, cancelable: true }));
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", cancelable: true }));
    expect(ed.onMouseContextMenu).toHaveBeenCalledTimes(2);
    t.events.onDestroy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(ed.onMouseClick).toHaveBeenCalledTimes(1);
  });

  it("isMenuKey", () => {
    expect(isMenuKey({ key: "ContextMenu", shiftKey: false })).toBe(true);
    expect(isMenuKey({ key: "F10", shiftKey: true })).toBe(true);
    expect(isMenuKey({ key: "F10", shiftKey: false })).toBe(false);
    expect(isMenuKey({ key: "Enter", shiftKey: true })).toBe(false);
  });
});
