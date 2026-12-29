import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOCommandScope, YGODuelPhase } from "ygo-core";
import { installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { idle, panelDuel } from "./assisted-options-panel.test-helper";

/** Undo against the empty Draw / Standby Phase that passes by itself: the real panel, and a server that answers a round trip later. */

const ROUND_TRIP_MS = 150;
const { Draw, Standby, Main1 } = YGODuelPhase;

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("HTMLButtonElement", class {}); vi.stubGlobal("HTMLSelectElement", class {});
  dom = installMiniDom();
});
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.unstubAllGlobals(); vi.useRealTimers(); });

/** In small steps: what the page shows follows the clock only between two acts. */
const wait = async (ms: number) => { for (let t = 0; t < ms; t += 50) await act(async () => { await vi.advanceTimersByTimeAsync(50); }); };

/** The player's turn, in `phases` so far (one move each). `refuses`: the server has nothing to undo. */
async function open({ phases = [Draw], options = { botDuel: true }, turnPlayer = 0, refuses = false, roundTrip = ROUND_TRIP_MS }: { phases?: YGODuelPhase[]; options?: Record<string, unknown>; turnPlayer?: number; refuses?: boolean; roundTrip?: number } = {}) {
  const moves = phases.map((phase) => ({ scope: YGOCommandScope.GAME, phase }));
  const commands = { index: moves.length - 1, get length() { return moves.length; }, at: (i: number) => moves[i] };
  const phase = () => moves[commands.index].phase;
  const next: Partial<Record<YGODuelPhase, YGODuelPhase>> = { [Draw]: Standby, [Standby]: Main1, [Main1]: YGODuelPhase.End };
  const made = panelDuel({ answer: () => ({ ...idle, nextPhase: next[phase()] }), options });
  const { duel, events, assist } = made;
  const serverActions = { ...duel.serverActions, undoAskedAt: 0 };
  Object.assign(duel, { serverActions });
  Object.assign(duel.ygo, { commands });
  Object.assign(duel.ygo.state, { turnPlayer, phase: phase() });
  const send = (event: string) => (events.dispatch as (name: string, data?: unknown) => void)(event, {});
  const show = () => { duel.ygo.state.phase = phase(); (duel.ygo.events.dispatch as (name: string, data?: unknown) => void)("set-duel-phase", {}); };
  const later = (move: () => void) => { setTimeout(move, ROUND_TRIP_MS); };
  const answer = assist.query.getMockImplementation()!;
  assist.query.mockImplementation(async () => { const now = await answer(); await new Promise<void>((resolve) => later(resolve)); return now; });
  assist.choose.mockImplementation(((action: { data: { phase: YGODuelPhase } }) => new Promise((resolve) => later(() => {
    moves.splice(commands.index + 1, moves.length, { scope: YGOCommandScope.GAME, phase: action.data.phase });
    commands.index++;
    show(); send("enable-game-actions");
    resolve({ ok: true });
  }))) as never);
  const step = (by: 1 | -1) => setTimeout(() => { commands.index += by; serverActions.undoAskedAt = 0; show(); send("assist-refresh"); }, roundTrip);
  root = createRoot(dom.container as never);
  await act(async () => root.render(<AssistedOptionsPanel duel={duel as never} />));
  return {
    assist, phase,
    undo: () => { serverActions.undoAskedAt = Date.now(); if (!refuses) step(-1); },
    redo: () => step(1),
    /** The player's own Next Phase (Space). */
    nextPhase: async () => { await act(async () => { (made.assistController.spaceAction as () => boolean)(); }); },
  };
}

describe("an empty Draw / Standby Phase", () => {
  it("passes by itself without an undo", async () => {
    const { phase } = await open();
    await wait(5000);
    expect(phase()).toBe(Main1);
  });

  it("stays after an undo, so the next undo goes further back", async () => {
    const { phase, undo } = await open();
    await wait(5000);
    undo(); await wait(2000);
    expect(phase()).toBe(Standby);
    undo(); await wait(2000);
    expect(phase()).toBe(Draw);
    await wait(60_000);
    expect(phase()).toBe(Draw);
  });

  it("stays when the undo was asked for just before the phase would pass", async () => {
    const { assist, phase, undo } = await open({ phases: [Draw, Standby] });
    await wait(ROUND_TRIP_MS + 550);
    undo(); await wait(5000);
    expect(phase()).toBe(Draw);
    expect(assist.choose).not.toHaveBeenCalled();
  });

  it("stays when the answer to that undo takes long", async () => {
    const { assist, phase, undo } = await open({ phases: [Draw, Standby], roundTrip: 8000 });
    await wait(ROUND_TRIP_MS + 550);
    undo(); await wait(15_000);
    expect(phase()).toBe(Draw);
    expect(assist.choose).not.toHaveBeenCalled();
  });

  it("passes after all when the server has nothing to undo", async () => {
    const { phase, undo } = await open({ refuses: true });
    await wait(ROUND_TRIP_MS + 550);
    undo(); await wait(15_000);
    expect(phase()).toBe(Main1);
  });

  it("passes by itself again after the player's own next move", async () => {
    const { phase, undo, nextPhase } = await open();
    await wait(5000);
    undo(); await wait(1000);
    undo(); await wait(1000);
    expect(phase()).toBe(Draw);
    await nextPhase(); await wait(5000);
    expect(phase()).toBe(Main1);
  });

  it("passes by itself again once all is redone, not before", async () => {
    const { phase, undo, redo } = await open({ phases: [Main1, Draw, Standby] });
    await wait(ROUND_TRIP_MS + 100);
    undo(); await wait(1000);
    undo(); await wait(1000);
    redo(); await wait(5000);
    expect(phase()).toBe(Draw);
    redo(); await wait(5000);
    expect(phase()).toBe(Main1);
  });

  it.each([
    ["between two people", { options: {} }],
    ["on the opponent's turn", { turnPlayer: 1 }],
  ])("never passes by itself %s, undo or not", async (_name, props) => {
    const { assist, undo } = await open({ phases: [Draw, Standby], ...props });
    await wait(5000);
    undo(); await wait(5000);
    expect(assist.choose).not.toHaveBeenCalled();
  });
});

describe("the chain window of a player new to bot duels", () => {
  const chainWindow = {
    available: true, pending: "chain", botDuel: true, ygoPhase: "Main Phase 1",
    respond: { activatable: [{ code: 7, ctrl: 0, loc: 8, seq: 0 }], canPass: true, forced: false, chainLength: 1, responding: true, chain: [{ code: 99, ctrl: 1, loc: 8, seq: 0 }] },
  };
  /** The window after `moves` moves, `undone` of them taken back. */
  async function openWindow(undone: number) {
    const moves = [{ scope: YGOCommandScope.GAME }, { scope: YGOCommandScope.GAME }];
    const { duel, assist } = panelDuel({ answer: () => chainWindow, options: { botDuel: true } });
    Object.assign(duel.ygo, { commands: { index: moves.length - 1 - undone, length: moves.length, at: (i: number) => moves[i] } });
    root = createRoot(dom.container as never);
    await act(async () => root.render(<AssistedOptionsPanel duel={duel as never} />));
    await wait(30_000);
    return assist.choose;
  }

  it("is answered by itself after a while", async () => { expect(await openWindow(0)).toHaveBeenCalled(); });
  it("waits for the player when an undo went back to it", async () => { expect(await openWindow(1)).not.toHaveBeenCalled(); });
});
