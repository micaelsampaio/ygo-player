import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ZONES = new Map<string, any>();
vi.mock("../../scripts/ygo-utils", () => ({
  getGameZone: (_duel: any, zoneData: any) => ZONES.get(`${zoneData.zone}${zoneData.player === 1 ? "2" : ""}-${zoneData.zoneIndex}`) ?? null,
}));

import { GLOW_BACK_MS, startFieldSelection } from "./field-selection";

function fakeDuel() {
  const listeners = new Map<string, Set<() => void>>();
  let nextId = 0;
  let active: { id: number; opts: any } | null = null;
  // Another action has the board (a card menu).
  let menu = false;
  const idle = new Set<() => void>();
  const selection = {
    startSelection: vi.fn((opts: any) => { active = { id: ++nextId, opts }; return nextId; }),
    isSelecting: (id: number) => active?.id === id,
  };
  const duel: any = {
    gameController: { getComponent: () => selection },
    events: {
      on: (e: string, f: () => void) => { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e)!.add(f); },
      off: (e: string, f: () => void) => listeners.get(e)?.delete(f),
    },
    actionManager: {
      clearAction: vi.fn(() => { active = null; menu = false; idle.forEach((f) => f()); }),
      isIdle: () => !active && !menu,
      onIdle: (f: () => void) => { idle.add(f); return () => { idle.delete(f); }; },
    },
  };
  return {
    duel,
    selection,
    active: () => active,
    // An animation cleared the field action, then re-enabled game actions.
    animate: () => { active = null; listeners.get("enable-game-actions")?.forEach((f) => f()); },
    openMenu: () => { active = null; menu = true; },
    idleListenerCount: () => idle.size,
    listenerCount: () => listeners.get("enable-game-actions")?.size ?? 0,
  };
}

describe("startFieldSelection", () => {
  const m1 = { zone: "M-1", getCardReference: () => ({ id: 1 }) };
  const m2 = { zone: "M-2", getCardReference: () => null };
  beforeEach(() => {
    vi.useFakeTimers();
    ZONES.clear();
    ZONES.set("M-1", m1);
    ZONES.set("M-2", m2);
  });
  afterEach(() => vi.useRealTimers());

  it("zone mode: glows every resolvable zone and answers a click with its value", () => {
    const f = fakeDuel();
    const onPick = vi.fn();
    startFieldSelection(f.duel, [{ zone: "M-1", value: "a" }, { zone: "M-2", value: "b" }, { zone: "S-9", value: "x" }], { selectionType: "zone", onPick });
    const opts = f.selection.startSelection.mock.calls[0][0];
    expect(opts.selectionType).toBe("zone");
    expect(opts.zones).toEqual([m1, m2]);
    opts.onSelectionCompleted(m2);
    expect(onPick).toHaveBeenCalledWith("b");
  });

  it("card mode: only zones holding a card; nothing starts when none do", () => {
    const f = fakeDuel();
    startFieldSelection(f.duel, [{ zone: "M-1", value: 0 }, { zone: "M-2", value: 1 }], { selectionType: "card", onPick: vi.fn() });
    expect(f.selection.startSelection.mock.calls[0][0].zones).toEqual([m1]);
    const g = fakeDuel();
    startFieldSelection(g.duel, [{ zone: "M-2", value: 1 }], { selectionType: "card", onPick: vi.fn() });
    expect(g.selection.startSelection).not.toHaveBeenCalled();
  });

  it("puts the glow back after an animation (next tick), not while it is still showing", () => {
    const f = fakeDuel();
    startFieldSelection(f.duel, [{ zone: "M-1", value: 0 }], { selectionType: "card", onPick: vi.fn() });
    expect(f.selection.startSelection).toHaveBeenCalledTimes(1);
    f.animate();
    expect(f.selection.startSelection).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(f.selection.startSelection).toHaveBeenCalledTimes(2);
  });

  it("the engine's question is held: a click away can't dismiss it", () => {
    const f = fakeDuel();
    startFieldSelection(f.duel, [{ zone: "M-1", value: 0 }], { selectionType: "zone", onPick: vi.fn() });
    expect(f.selection.startSelection.mock.calls[0][0]).toMatchObject({ held: true, again: false });
  });

  it("the glow comes back once a menu that replaced it is closed, not while it is open", () => {
    const f = fakeDuel();
    startFieldSelection(f.duel, [{ zone: "M-1", value: 0 }], { selectionType: "zone", onPick: vi.fn() });
    // A tap on a hand card: the glow's action is cleared, then the menu opens.
    f.duel.actionManager.clearAction();
    f.openMenu();
    vi.advanceTimersByTime(GLOW_BACK_MS * 5);
    expect(f.selection.startSelection).toHaveBeenCalledTimes(1);
    f.duel.actionManager.clearAction();
    vi.advanceTimersByTime(GLOW_BACK_MS);
    expect(f.selection.startSelection).toHaveBeenCalledTimes(2);
    expect(f.selection.startSelection.mock.calls[1][0]).toMatchObject({ held: true, again: true });
  });

  it("cleanup takes a still-showing glow down, stops listening, and ignores late picks", () => {
    const f = fakeDuel();
    const onPick = vi.fn();
    const dispose = startFieldSelection(f.duel, [{ zone: "M-1", value: 7 }], { selectionType: "zone", onPick });
    const opts = f.selection.startSelection.mock.calls[0][0];
    expect(f.listenerCount()).toBe(1);
    dispose();
    expect(f.duel.actionManager.clearAction).toHaveBeenCalledTimes(1);
    expect(f.listenerCount()).toBe(0);
    expect(f.idleListenerCount()).toBe(0);
    opts.onSelectionCompleted(m1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("cleanup leaves the field action alone when the glow is no longer showing", () => {
    const f = fakeDuel();
    const dispose = startFieldSelection(f.duel, [{ zone: "M-1", value: 7 }], { selectionType: "zone", onPick: vi.fn() });
    f.openMenu();
    dispose();
    expect(f.duel.actionManager.clearAction).not.toHaveBeenCalled();
  });
});
