import * as THREE from "three";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Card } from "ygo-core";

vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));

import { LONG_PRESS_MS, YGOMouseEvents } from "../core/components/YGOMouseEvents";
import type { YGODuel } from "../core/YGODuel";
import { CardZone } from "../game/CardZone";
import { GameCardHand } from "../game/GameCardHand";
import type { YGOUiElement } from "../types";
import { CardMenu } from "./components/CardMenu";
import { mayReadCard } from "../domain/readable-card";

/** Reading a card from the card itself: a touch hold, R, and the menu's first row; never a hidden card. */

const g = globalThis as any;
const had = { MouseEvent: g.MouseEvent, document: g.document };
beforeAll(() => {
  g.MouseEvent = class extends Event { clientX = 10; clientY = 10; constructor(type: string) { super(type, { cancelable: true }); } };
  g.document = new EventTarget();
});
afterAll(() => Object.assign(g, had));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const card = (over: Partial<Card> = {}) =>
  ({ id: 46986414, name: "Dark Magician", type: "Normal Monster", owner: 0, originalOwner: 0, position: "faceup-attack", images: { small_url: "x.jpg" }, ...over }) as unknown as Card;

type Seen = { showCards: boolean; controlCards?: boolean };
/** A duel seen from player 0's side; `seen` says whose hidden cards are shown (a spectator: nobody's). */
function makeDuel(seen: [Seen, Seen] = [{ showCards: true }, { showCards: false }]) {
  const dispatch = vi.fn();
  const texture = new THREE.Texture();
  const duel = {
    core: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
    assets: { getTexture: () => texture, getCardTexture: () => texture },
    fields: seen.map((s) => ({ settings: { backCardPath: "back.jpg", ...s } })),
    gameController: { getComponent: () => undefined },
    perspective: { playerIndex: 0, isPlayerPOV: (p: number) => p === 0, isPlayer: (p: number) => p === 0 },
    ygo: { options: {} },
    events: { dispatch },
    destroy: vi.fn(),
  } as unknown as YGODuel;
  const opened = () => dispatch.mock.calls.filter(([name, menu]) => name === "set-ui-menu" && menu.type === "selected-card-highlight").map(([, menu]) => menu.data.card.name);
  return { duel, dispatch, opened };
}

function handCard(duel: YGODuel, player: number, c: Card) {
  const el = new GameCardHand({ duel, player });
  el.setCard(c);
  el.setIsVisible(!!duel.fields[player].settings.showCards);
  return el;
}
function zoneCard(duel: YGODuel, zone: string, c: Card | null) {
  const el = new CardZone({ duel, zone: zone as any, position: new THREE.Vector3(), rotation: new THREE.Euler() } as any);
  (el as any).card = c ? { cardReference: c } : null;
  return el;
}

function pointerOn(duel: YGODuel, el: YGOUiElement) {
  const mouse = new YGOMouseEvents(duel);
  mouse.start();
  const object = { uiElementRef: el, visible: true };
  vi.spyOn(mouse as any, "getIntersectsElements").mockReturnValue([{ object }]);
  const ref = mouse.eventsReference;
  const pointer = (name: string, pointerType: string, x = 10) => ref[name]({ nativeEvent: Object.assign(new MouseEvent(name), { pointerType, clientX: x }) });
  const key = (init: object, target?: object) => {
    const e = Object.assign(new Event("keydown", { cancelable: true }), { key: "r", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }, init);
    if (target) Object.defineProperty(e, "target", { value: target });
    (mouse as any).event_OnKeyDown(e);
    return e;
  };
  return {
    mouse, key,
    hold: (type = "touch") => { pointer("onPointerDown", type); vi.advanceTimersByTime(LONG_PRESS_MS + 10); },
    release: () => { pointer("onPointerUp", "touch"); const e = new MouseEvent("click"); ref.onMouseDown(e); ref.onClick(e); },
    move: () => pointer("onPointerMove", "touch", 60),
    down: () => pointer("onPointerDown", "touch"),
    hover: () => { (mouse as any).hoverElement = el; },
  };
}

const HIDDEN: [string, (duel: YGODuel) => YGOUiElement][] = [
  ["a card in the opponent's hand", (d) => handCard(d, 1, card({ owner: 1, originalOwner: 1 }))],
  ["the opponent's face-down monster", (d) => zoneCard(d, "M2-3", card({ owner: 1, originalOwner: 1, position: "facedown" }))],
  ["the opponent's face-down trap", (d) => zoneCard(d, "S2-1", card({ owner: 1, originalOwner: 1, position: "facedown" }))],
  ["a card without data (id 0), on your own side", (d) => zoneCard(d, "S-1", card({ id: 0, name: "Unknown Card" }))],
  ["an empty zone", (d) => zoneCard(d, "M-1", null)],
];
const SHOWN: [string, (duel: YGODuel) => YGOUiElement][] = [
  ["a card in your hand", (d) => handCard(d, 0, card())],
  ["your own face-down card", (d) => zoneCard(d, "S-1", card({ position: "facedown" }))],
  ["the opponent's face-up monster", (d) => zoneCard(d, "M2-3", card({ owner: 1, originalOwner: 1 }))],
];

describe("a touch hold and R read the card", () => {
  it.each(SHOWN)("%s", (_, make) => {
    const { duel, opened } = makeDuel();
    const t = pointerOn(duel, make(duel));
    t.hold();
    expect(opened()).toEqual(["Dark Magician"]);
    t.hover();
    expect(t.key({}).defaultPrevented).toBe(true);
    expect(opened()).toEqual(["Dark Magician", "Dark Magician"]);
  });

  it.each(HIDDEN)("never %s, also not by the mouse hold", (_, make) => {
    const { duel, dispatch, opened } = makeDuel();
    const el = make(duel);
    const t = pointerOn(duel, el);
    t.hold();
    t.hover();
    t.key({});
    el.onMouseDown?.(new MouseEvent("mousedown"));
    expect(opened()).toEqual([]);
    for (const [name, args] of dispatch.mock.calls) if (name === "on-card-mouse-down") expect(args.card).toBeNull();
  });

  it("a watcher reads face-up cards only, on both sides", () => {
    const { duel, opened } = makeDuel([{ showCards: false }, { showCards: false }]);
    for (const el of [handCard(duel, 0, card()), zoneCard(duel, "S-1", card({ position: "facedown" }))]) pointerOn(duel, el).hold();
    expect(opened()).toEqual([]);
    pointerOn(duel, zoneCard(duel, "M-1", card())).hold();
    expect(opened()).toEqual(["Dark Magician"]);
  });

  it("a card turned face-down during the hold stays hidden", () => {
    const { duel, opened } = makeDuel();
    const c = card({ owner: 1, originalOwner: 1 });
    const t = pointerOn(duel, zoneCard(duel, "M2-3", c));
    t.down();
    vi.advanceTimersByTime(LONG_PRESS_MS - 50);
    (c as any).position = "facedown";
    vi.advanceTimersByTime(100);
    expect(opened()).toEqual([]);
  });

  it("the hold puts a lifted hand card back, and its release is not a tap on the card or the dialog", () => {
    const { duel, opened } = makeDuel();
    const el = handCard(duel, 0, card());
    const click = vi.spyOn(el, "onMouseClick" as any).mockImplementation(() => {});
    const t = pointerOn(duel, el);
    const cancel = vi.fn();
    t.mouse.dragHandler = { onPointerDown() {}, onPointerMove() {}, onPointerUp() {}, onPointerCancel() {}, isDragging: () => true, consumeClick: () => false, cancel };
    t.hold();
    expect(opened()).toHaveLength(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    const end = new Event("touchend", { cancelable: true });
    document.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
    t.release();
    expect(click).not.toHaveBeenCalled();
    // Only that one release: the next touch is an ordinary one again.
    vi.advanceTimersByTime(1000);
    const next = new Event("touchend", { cancelable: true });
    document.dispatchEvent(next);
    expect(next.defaultPrevented).toBe(false);
  });

  it("a short tap, a moving finger and a mouse button are no touch hold", () => {
    const { duel, opened } = makeDuel();
    const el = handCard(duel, 0, card());
    const click = vi.spyOn(el, "onMouseClick" as any).mockImplementation(() => {});
    const t = pointerOn(duel, el);
    t.down(); vi.advanceTimersByTime(200); t.release(); vi.advanceTimersByTime(1000);
    t.down(); t.move(); vi.advanceTimersByTime(1000);
    t.hold("mouse");
    expect(opened()).toEqual([]);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("R stays a letter in a text field, and the browser's reload with Ctrl or Cmd", () => {
    const { duel, opened } = makeDuel();
    const t = pointerOn(duel, handCard(duel, 0, card()));
    t.hover();
    t.key({}, { tagName: "TEXTAREA" });
    t.key({ ctrlKey: true });
    t.key({ metaKey: true });
    expect(opened()).toEqual([]);
  });
});

describe("a card menu's first row", () => {
  const menu = (c: Card, zone: string) => renderToStaticMarkup(<CardMenu assist={{ duel: makeDuel().duel, card: c, zone }}><button>Move</button></CardMenu>);

  it("names the card and offers its text, before the moves", () => {
    const html = menu(card(), "H-1");
    expect(html).toMatch(/Dark Magician<\/span><span[^>]*>Read<\/span>/);
    expect(html.indexOf("Read")).toBeLessThan(html.indexOf("Move"));
    expect(menu(card({ owner: 1, originalOwner: 1 }), "GY")).toContain("Read");
  });

  it("says nothing about a card this player may not see", () => {
    const theirs = { owner: 1, originalOwner: 1 };
    for (const html of [
      menu(card(theirs), "H2-1"), menu(card({ ...theirs, position: "facedown" }), "S2-1"),
      menu(card({ ...theirs, position: "facedown" }), "B"), menu(card({ id: 0, name: "Unknown Card" }), "S-1"),
    ]) {
      expect(html).not.toContain("Read");
      expect(html).not.toContain("Dark Magician");
      expect(html).toContain("Move");
    }
  });
});

describe("a challenge's face-down cards", () => {
  const theirs = (known: boolean | undefined, over: Partial<Card> = {}) => card({ owner: 1, originalOwner: 1, position: "facedown", known, ...over } as Partial<Card>);
  /** A replay, or a room that shows and controls every card. */
  const ALL: [Seen, Seen] = [{ showCards: true, controlCards: true }, { showCards: true, controlCards: true }];
  const readBy = (seen: [Seen, Seen] | undefined, make: (duel: YGODuel) => YGOUiElement) => {
    const { duel, opened, dispatch } = makeDuel(seen);
    Object.assign(duel, { gameActions: { setSelectedCard: (data: unknown) => dispatch("set-selected-card", data) } });
    const el = make(duel);
    const t = pointerOn(duel, el);
    t.hold();
    t.hover();
    t.key({});
    el.onMouseEnter?.(new MouseEvent("pointermove") as never);
    vi.advanceTimersByTime(2000);
    return { opened: opened(), told: JSON.stringify(dispatch.mock.calls, (k, v) => (k === "duel" ? undefined : v)) };
  };

  it.each(["S2-1", "M2-3", "EMZ2-1", "F2"])("a known one on %s can be read by the solver", (zone) => {
    expect(readBy(undefined, (d) => zoneCard(d, zone, theirs(true))).opened).toContain("Dark Magician");
  });

  it.each(["S2-1", "M2-3", "EMZ2-1", "F2"])("a hidden one on %s stays hidden where a replay shows all cards", (zone) => {
    const { opened, told } = readBy(ALL, (d) => zoneCard(d, zone, theirs(false)));
    expect(opened).toEqual([]);
    expect(told).not.toContain("Dark Magician");
  });

  it("without a mark a replay shows it, and a duel does not, as before", () => {
    expect(readBy(ALL, (d) => zoneCard(d, "S2-1", theirs(undefined))).opened).toContain("Dark Magician");
    expect(readBy(undefined, (d) => zoneCard(d, "S2-1", theirs(undefined))).opened).toEqual([]);
  });

  it("once turned up, everybody reads it", () => {
    expect(readBy(undefined, (d) => zoneCard(d, "S2-1", theirs(false, { position: "faceup" }))).opened).toContain("Dark Magician");
  });

  it("back in the hand, neither mark shows it to the solver", () => {
    expect(mayReadCard(makeDuel().duel, theirs(true), "H2-1")).toBe(false);
    expect(mayReadCard(makeDuel(ALL).duel, theirs(false), "H2-1")).toBe(false);
    expect(mayReadCard(makeDuel(ALL).duel, theirs(false), "GY2-1")).toBe(true);
  });

  it("a known card banished face-down is as unknown as any", () => {
    expect(mayReadCard(makeDuel().duel, theirs(true), "B2-1")).toBe(false);
    expect(mayReadCard(makeDuel(ALL).duel, theirs(false), "B2-1")).toBe(false);
  });
});
