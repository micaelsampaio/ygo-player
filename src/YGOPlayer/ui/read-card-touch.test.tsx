/* eslint-disable @typescript-eslint/no-explicit-any -- hand-rolled stubs */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType, type Card } from "ygo-core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ActionAttackSelection } from "../actions/ActionAttackSelection";
import { ActionCardSelection } from "../actions/ActionSelectCard";
import { LONG_PRESS_MS, YGOMouseEvents } from "../core/components/YGOMouseEvents";
import { YGOHandDrag } from "../core/components/YGOHandDrag";
import type { YGODuel } from "../core/YGODuel";
import type { YGODuelUIEvents } from "../core/YGODuelUIEvents";
import { EventBus } from "../scripts/event-bus";
import { CardMaterialsMenu } from "./actions/card-materials-menu";
import { Chat } from "./menus/menu-panel/components/chat";
import { SelectedCardHighlightedMenu } from "./menus/select-card-highligh-menu";
import { pileCardPressHandlers } from "./menus/pile-viewer";
import { XyzMonsterMaterialsMenu } from "./menus/xyz-monster-materials";
import { findAll, installMiniDom } from "./components/player-hud/mini-dom.test-helper";
import { bindUiControllerEvents } from "./YGOUiController";

/** A finger held on a card only reads it: not through a sheet, not as a right click, not while scrolling. */

const card = { id: 7, index: 1, name: "Zubaba Knight", type: "Effect Monster", frameType: "effect", owner: 0, originalOwner: 0, position: "faceup", images: { small_url: "a.jpg" }, materials: [] } as unknown as Card;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MouseEvent", class extends Event { clientX: number; clientY: number; constructor(type: string, init: any = {}) { super(type, init); this.clientX = init.clientX ?? 0; this.clientY = init.clientY ?? 0; } });
  vi.stubGlobal("document", new EventTarget());
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function board() {
  const canvas = {};
  const dispatch = vi.fn();
  const duel = { core: { camera: new THREE.PerspectiveCamera(), renderer: { domElement: canvas } }, events: { dispatch } } as unknown as YGODuel;
  const mouse = new YGOMouseEvents(duel);
  mouse.start();
  vi.spyOn(mouse as any, "getIntersectsElements").mockReturnValue([{ object: { visible: true, uiElementRef: { readableCard: () => card } } }]);
  const hold = (target: object) => {
    mouse.eventsReference.onPointerDown({ nativeEvent: { pointerType: "touch", clientX: 5, clientY: 5, target } });
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
  };
  return { mouse, canvas, hold, opened: () => dispatch.mock.calls.length };
}

describe("a hold on the board", () => {
  it("reads the card only with the finger on the board itself, not on a sheet over it", () => {
    const t = board();
    t.hold({ tagName: "BUTTON" });
    expect(t.opened()).toBe(0);
    t.hold(t.canvas);
    expect(t.opened()).toBe(1);
  });
});

describe("the contextmenu Android sends for a hold", () => {
  /** `inside`: the selectors its target answers to. */
  const send = (pointerType: string | undefined, inside: string[], pressed?: string) => {
    if (pressed) document.dispatchEvent(Object.assign(new Event("pointerdown"), { pointerType: pressed }));
    const e = Object.assign(new Event("contextmenu", { cancelable: true, bubbles: true }), { pointerType });
    Object.defineProperty(e, "target", { value: { closest: (s: string) => s.split(",").some((one) => inside.includes(one)) || null } });
    const stopped = vi.spyOn(e, "stopPropagation");
    document.dispatchEvent(e);
    return { stopped: stopped.mock.calls.length > 0, prevented: e.defaultPrevented };
  };

  it("is no right click (it targeted your Extra Deck card for the opponent), and brings no picture menu", () => {
    const t = board();
    expect(send("touch", [".ygo-player-core", "img"])).toEqual({ stopped: true, prevented: true });
    expect(send(undefined, [".ygo-player-core", "canvas"], "touch")).toEqual({ stopped: true, prevented: true });
    // A text field keeps the phone's paste menu.
    expect(send("touch", [".ygo-player-core"])).toEqual({ stopped: true, prevented: false });
    t.mouse.onDestroy();
    expect(send("touch", [".ygo-player-core", "img"])).toEqual({ stopped: false, prevented: false });
  });

  it("a mouse's right click, and a hold outside the duel, are left alone", () => {
    board();
    expect(send("mouse", [".ygo-player-core", "img"], "touch")).toEqual({ stopped: false, prevented: false });
    expect(send(undefined, [".ygo-player-core", "img"], "mouse")).toEqual({ stopped: false, prevented: false });
    expect(send("touch", ["img"])).toEqual({ stopped: false, prevented: false });
  });
});

describe("a hold on a card in a pile list", () => {
  const touch = (type: string, y: number) => { const p = { clientX: 10, clientY: y }; return { type, touches: [p], changedTouches: [p] } as any; };

  it("ends when the finger scrolls or the browser takes the touch, not when it trembles", () => {
    const dispatch = vi.fn();
    const handlers = pileCardPressHandlers({ fields: [], events: { dispatch } } as unknown as YGODuel, card, "GY");
    const names = () => dispatch.mock.calls.map(([name]) => name);
    handlers.onTouchStart(touch("touchstart", 100));
    handlers.onTouchMove(touch("touchmove", 104));
    expect(names()).toEqual(["on-card-mouse-down"]);
    handlers.onTouchMove(touch("touchmove", 130));
    expect(names()).toEqual(["on-card-mouse-down", "on-card-mouse-up"]);
    handlers.onTouchCancel(touch("touchcancel", 130));
    expect(names()).toEqual(["on-card-mouse-down", "on-card-mouse-up", "on-card-mouse-up"]);
  });
});

describe("while a zone or card is being asked for", () => {
  it("the big card opens and closes over the question; any other menu still ends it", () => {
    const events = new EventBus<YGODuelUIEvents>();
    const clearAction = vi.fn();
    bindUiControllerEvents({ events, actionManager: { clearAction, action: { name: "x", asking: true } } } as any, { setAction: vi.fn(), setMenus: vi.fn(), setGameConfig: vi.fn() });
    events.dispatch("set-ui-menu", { group: "card-highlight", type: "selected-card-highlight" });
    events.dispatch("toggle-ui-menu", { group: "card-highlight", type: "selected-card-highlight" });
    events.dispatch("close-ui-menu", { group: "card-highlight" });
    expect(clearAction).not.toHaveBeenCalled();
    events.dispatch("set-ui-menu", { group: "game-overlay", type: "graveyard" });
    expect(clearAction).toHaveBeenCalledTimes(1);
  });

  it("the zone selection says that it asks", () => {
    vi.spyOn(ActionCardSelection.prototype as any, "createCardSelections").mockImplementation(() => {});
    expect(new ActionCardSelection({ duel: { gameController: { getComponent: () => undefined } } as any }).asking).toBe(true);
  });

  it("the attack target selection says so too: reading the target cancelled the attack", () => {
    expect(new ActionAttackSelection({} as any).asking).toBe(true);
  });

  it("a right click beside the big card closes it as the card's own menu, and a press in a dialog keeps its default", () => {
    vi.unstubAllGlobals();
    const dom = installMiniDom();
    const root = createRoot(dom.container as never);
    try {
      const dispatch = vi.fn();
      const full = { ...card, desc: "Text", atk: 1, def: 1, level: 4, attribute: "DARK", race: "Warrior" } as unknown as Card;
      act(() => root.render(<SelectedCardHighlightedMenu duel={{ events: { dispatch } } as any} card={full} visible />));
      const backdrop = findAll(dom.container as never, (el) => el.className.includes("ygo-player-dialog-container"))[0] as any;
      const props = backdrop[Object.keys(backdrop).find((k) => k.startsWith("__reactProps"))!];
      vi.stubGlobal("HTMLInputElement", class {});
      const press = { target: backdrop, currentTarget: backdrop, stopPropagation: vi.fn(), preventDefault: vi.fn() };
      props.onMouseDown(press);
      expect(press.stopPropagation).toHaveBeenCalled();
      expect(press.preventDefault).not.toHaveBeenCalled();
      props.onContextMenu(press);
      expect(dispatch).toHaveBeenCalledWith("close-ui-menu", { group: "card-highlight" });
    } finally {
      act(() => root.unmount());
      dom.restore();
    }
  });

  it("a resting finger does not lift the hand card, a pull still does", () => {
    const canvas = { addEventListener() {}, removeEventListener() {}, setPointerCapture() {}, releasePointerCapture() {} };
    const clearAction = vi.fn();
    const targets = vi.fn(() => null);
    const duel = {
      core: { renderer: { domElement: canvas } }, fields: [], perspective: { playerIndex: 0 }, isGameActive: true, mouseEvents: {},
      actionManager: { actionsEnabled: true, action: { name: "x", asking: true }, clearAction }, events: { on() {}, off() {} },
    };
    const drag = new YGOHandDrag(duel as any);
    drag.start();
    drag.setProvider({ targets, drop: vi.fn() });
    const at = (y: number) => ({ pointerId: 1, pointerType: "touch", clientX: 10, clientY: y, target: canvas }) as unknown as PointerEvent;
    const held = { isUiCardElement: true, handIndex: 0, player: 0, isVisible: true, card, gameObject: { parent: {} } } as any;
    drag.onPointerDown(at(500), held);
    vi.advanceTimersByTime(400);
    expect(targets).not.toHaveBeenCalled();
    drag.onPointerUp(at(500));
    drag.onPointerDown(at(500), held);
    drag.onPointerMove(at(460));
    expect(targets).toHaveBeenCalledTimes(1);
  });
});

describe("Xyz materials", () => {
  const duel = { ygo: {}, fields: [], assets: { cardImageUrl: () => "a.jpg" }, events: { dispatch: vi.fn(), on() {}, off() {} } } as any;
  const xyz = { ...card, materials: [card] } as unknown as Card;

  it("can be read: from the list by a hold, from their menu by its first row", () => {
    expect(renderToStaticMarkup(<XyzMonsterMaterialsMenu duel={duel} card={xyz} zone="M-1" visible />)).toContain('alt="Zubaba Knight"');
    pileCardPressHandlers(duel, card, "ORU").onMouseDown({ nativeEvent: {} } as any);
    expect(duel.events.dispatch).toHaveBeenCalledWith("on-card-mouse-down", expect.objectContaining({ card }));
    const menu = renderToStaticMarkup(<CardMaterialsMenu {...({ duel, card: xyz, material: card, originZone: "M-1", mouseEvent: {}, htmlCardElement: null } as any)} />);
    expect(menu).toMatch(/Zubaba Knight<\/span><span[^>]*>Read/);
  });
});

describe("the chat of a watcher", () => {
  const html = (type: YGOClientType) => renderToStaticMarkup(<Chat duel={{
    client: { type }, config: { gameMode: "DUEL" }, events: new EventBus<any>(), ygo: { options: {}, events: new EventBus<any>(), commands: { index: -1, at: () => undefined } },
  } as any} sheet={{ open: true, onClose: () => {} }} />);

  it("shows the messages and no field: the server takes lines from the players only", () => {
    expect(html(YGOClientType.PLAYER)).toContain("Type a message");
    expect(html(YGOClientType.SPECTATOR)).toContain("No messages yet.");
    expect(html(YGOClientType.SPECTATOR)).not.toContain("<form");
  });
});
