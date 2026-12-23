import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { YGODuel } from "../core/YGODuel";
import { YGOActionManager } from "../core/components/YGOAction";
import { YGOMapClick } from "../core/YGOMapClick";
import { CardZone } from "../game/CardZone";
import { ActionCardSelection } from "./ActionSelectCard";

vi.mock("../scripts/ygo-utils", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getScreenPositionFromWorld: () => ({ x: 0, y: 0 }),
}));

/** A board with the real zones, map, action manager and card selection. */
function board() {
  const dispatched: Array<{ event: string; data?: any }> = [];
  const mouseEvents: any = { registerElement: vi.fn(), onClickCb: null };
  const manager = new YGOActionManager();
  const setSelectedCard = vi.fn();
  const duel: any = {
    core: { scene: new THREE.Scene(), unscaledDeltaTime: 0 },
    gameController: { getComponent: () => mouseEvents },
    actionManager: manager,
    globalHotKeysManager: { on: vi.fn(() => () => {}) },
    gameActions: { setSelectedCard },
    tasks: { startTask: vi.fn() },
    assistController: {},
    perspective: { playerIndex: 0 },
    events: {
      dispatch: vi.fn((event: string, data?: unknown) => {
        dispatched.push({ event, data });
        if (event === "clear-ui-action") manager.clearAction();
      }),
    },
  };
  const zone = (name: string, x: number) => new CardZone({
    duel: duel as YGODuel, player: 0, zone: name as never, position: new THREE.Vector3(x, 0, 0), rotation: new THREE.Euler(),
  });
  const monsters = [zone("M-1", 0), zone("M-2", 5)];
  const spell = zone("S-1", 0);
  const emz = [zone("EMZ-1", 1), zone("EMZ-2", 2)];
  duel.fields = [{ monsterZone: monsters, spellTrapZone: [spell], fieldZone: zone("F", 9), extraMonsterZone: emz }];
  const selection = new ActionCardSelection({ duel });
  selection.createCardSelections();
  const map = new YGOMapClick(duel);
  const event = () => ({ preventDefault() {}, stopPropagation() {} }) as unknown as MouseEvent;
  return {
    duel, manager, selection, monsters, spell, dispatched, setSelectedCard, mouseEvents,
    /** A click as YGOMouseEvents delivers it: the element, then the active selection. */
    click(target: CardZone | null) {
      (target ?? map).onMouseClick!(event());
      mouseEvents.onClickCb?.({ event: event(), elements: [{ object: (target ?? map).gameObject }] });
    },
  };
}

describe("ActionCardSelection", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }) });
    vi.stubGlobal("navigator", { userAgent: "iPhone" });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("the engine's zone question survives a tap on another zone and on the empty board", () => {
    const b = board();
    const onPick = vi.fn();
    const id = b.selection.startSelection({ zones: b.monsters, selectionType: "zone", held: true, onSelectionCompleted: onPick });
    b.click(b.spell);
    expect(b.selection.isSelecting(id)).toBe(true);
    b.click(null);
    expect(b.selection.isSelecting(id)).toBe(true);
    b.click(b.monsters[1]);
    expect(onPick).toHaveBeenCalledWith(b.monsters[1]);
    // Answered: the board's clicks are its own again.
    expect(b.selection.uncancellable).toBe(false);
    expect(b.manager.isIdle()).toBe(true);
    expect(b.dispatched[b.dispatched.length - 1].event).toBe("clear-ui-action");
  });

  it("a manual duel's selection still ends on a tap elsewhere", () => {
    for (const elsewhere of ["spell", "map"] as const) {
      const b = board();
      const id = b.selection.startSelection({ zones: b.monsters, selectionType: "zone", onSelectionCompleted: vi.fn() });
      b.click(elsewhere === "spell" ? b.spell : null);
      expect(b.selection.isSelecting(id)).toBe(false);
      expect(b.manager.isIdle()).toBe(true);
    }
  });

  it("tells what to choose, counts the picks, and its Cancel ends it; the engine's question brings its own line", () => {
    const b = board();
    const menu = () => b.dispatched.filter((d) => d.event === "set-ui-action").pop()!.data.data;
    const cardOf = () => ({ position: "faceup-attack" });
    b.monsters.forEach((z) => { z.getCardReference = cardOf as never; });
    b.selection.startMultipleSelection({ zones: b.monsters, selectionType: "card", titleFor: (n) => `Choose materials for X (${n} chosen)`, onSelectionCompleted: vi.fn() });
    expect(menu().title).toBe("Choose materials for X (0 chosen)");
    b.monsters[0].onClickCb!(b.monsters[0]);
    expect(menu().title).toBe("Choose materials for X (1 chosen)");
    menu().onCancel();
    expect(b.manager.isIdle()).toBe(true);

    b.selection.startSelection({ zones: b.monsters, selectionType: "zone", title: "Choose a zone for X", onSelectionCompleted: vi.fn() });
    expect(menu().title).toBe("Choose a zone for X");
    b.selection.startSelection({ zones: b.monsters, selectionType: "zone", held: true, onSelectionCompleted: vi.fn() });
    expect(menu().title).toBeUndefined();
  });

  it("put back on a phone, it keeps the card being read selected", () => {
    const b = board();
    b.selection.startSelection({ zones: b.monsters, selectionType: "zone", held: true, onSelectionCompleted: vi.fn() });
    expect(b.setSelectedCard).toHaveBeenCalledTimes(1);
    b.selection.startSelection({ zones: b.monsters, selectionType: "zone", held: true, again: true, onSelectionCompleted: vi.fn() });
    expect(b.setSelectedCard).toHaveBeenCalledTimes(1);
  });

  it("onIdle tells when an action ended with nothing in its place", () => {
    const manager = new YGOActionManager();
    const idle = vi.fn();
    const off = manager.onIdle(idle);
    manager.setAction({ name: "menu" });
    expect(idle).not.toHaveBeenCalled();
    manager.clearAction();
    expect(idle).toHaveBeenCalledTimes(1);
    off();
    manager.clearAction();
    expect(idle).toHaveBeenCalledTimes(1);
  });
});
