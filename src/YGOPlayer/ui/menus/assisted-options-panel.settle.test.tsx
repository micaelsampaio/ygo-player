import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { panelDuel } from "./assisted-options-panel.test-helper";

/**
 * When the next question shows after a choice: the real panel on a fake duel. A question counts as
 * shown when the panel says it is open ("relay-decision").
 */

/** A chain window; `code` tells one from the other. */
const chain = (code: number) => ({
  available: true, pending: "chain",
  respond: { activatable: [{ code, ctrl: 0, loc: 2, seq: 0 }], canPass: true, forced: false, chainLength: 0, responding: false, chain: [] },
});
const nothing = { available: false };
/** How long the server's answer takes. */
const ROUND_TRIP_MS = 20;
const FIRST = chain(1), SECOND = chain(2), THIRD = chain(3);

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.useRealTimers(); });

const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); await flush(); };

/** The panel with FIRST on screen, on the turn of `turnPlayer` (this player is 0). */
async function mounted(turnPlayer: number) {
  let answer: unknown = FIRST;
  let busy = false;
  let start = 0;
  const { duel, events, assist } = panelDuel({ answer: () => answer });
  assist.query = vi.fn(() => { const now = answer; return new Promise((resolve) => setTimeout(() => resolve(now), ROUND_TRIP_MS)); });
  duel.ygo.state.turnPlayer = turnPlayer;
  duel.commands.isBusy = () => busy;
  Object.assign(duel.serverActions, { movesReceived: 0 });
  const bus = events as unknown as { dispatch(e: string, d?: unknown): void; on(e: string, f: (p: { open: boolean }) => void): void };
  const dispatch = (e: string, d?: unknown) => bus.dispatch(e, d);
  /** [ms since the choice, open?, the card the question on screen is about] */
  const seen: [number, boolean, number | undefined][] = [];
  bus.on("relay-decision", ({ open }) => {
    const shown = duel.assistController.options as { respond?: { activatable: { code: number }[] } } | null;
    seen.push([Date.now() - start, open, open ? shown?.respond?.activatable[0].code : undefined]);
  });
  root = createRoot(dom.container as never);
  act(() => root.render(<AssistedOptionsPanel duel={duel as never} />));
  await advance(5000);
  return {
    seen,
    answers: (next: unknown) => { answer = next; },
    /** A move of the server's: it is on the board's queue until `boardStill`. */
    move: () => { busy = true; (duel.serverActions as unknown as { movesReceived: number }).movesReceived++; },
    boardStill: async ({ says = true } = {}) => { busy = false; if (says) act(() => dispatch("enable-game-actions")); await flush(); },
    turnOf: (player: number) => { duel.ygo.state.turnPlayer = player; },
    /** A card's own move, sent the way a double-click, its menu or a drag does. */
    card: async (how: object) => { act(() => dispatch("assist-choose-row", { key: "Activate:2", commandType: "Activate", data: { id: 2 }, ...how })); await flush(); },
    chosen: () => assist.choose.mock.calls.length,
    text: () => dom.container.textContent as string,
    ask: async () => { await act(async () => { void duel.assistController.query(); }); await advance(ROUND_TRIP_MS); },
    choose: async (next: unknown) => {
      act(() => dispatch("assist-choice-start"));
      await flush();
      seen.length = 0;
      start = Date.now();
      answer = next;
      await act(async () => { await duel.assistController.choose({ commandType: "Pass", data: {} } as never); });
      act(() => dispatch("assist-choice-done"));
      await flush();
    },
  };
}
const opened = (seen: [number, boolean, number | undefined][]) => seen.filter(([, open]) => open).map(([ms, , code]) => [ms, code]);

describe("after a choice on the player's own turn", () => {
  it("shows the next question as soon as the engine has answered", async () => {
    const t = await mounted(0);
    await t.choose(SECOND);
    await advance(ROUND_TRIP_MS);
    expect(opened(t.seen)).toEqual([[ROUND_TRIP_MS, 2]]);
  });

  it("an answer with nothing to offer ends no wait; the question after it shows at once", async () => {
    const t = await mounted(0);
    await t.choose(nothing);
    await advance(300);
    expect(opened(t.seen)).toEqual([]);
    t.answers(SECOND);
    await t.ask();
    expect(opened(t.seen)).toEqual([[300 + ROUND_TRIP_MS, 2]]);
  });

  it("an answer with nothing to offer waits as before: the panel doesn't say so while moves may come", async () => {
    const t = await mounted(0);
    await t.choose(nothing);
    await advance(ROUND_TRIP_MS);
    const waiting = t.text();
    await advance(600);
    expect(t.text()).toBe(waiting);
    await advance(400);
    expect(t.text()).not.toBe(waiting);
  });

  it("still waits for the moves on the board", async () => {
    const t = await mounted(0);
    t.move();
    await t.choose(SECOND);
    await advance(2000);
    expect(opened(t.seen)).toEqual([]);
    await t.boardStill();
    expect(opened(t.seen)).toEqual([[2000, 2]]);
  });
});

describe("after a choice on the opponent's turn", () => {
  it("keeps the wait: their next move may still be coming", async () => {
    const t = await mounted(1);
    await t.choose(SECOND);
    await advance(690);
    expect(opened(t.seen)).toEqual([]);
    await advance(400);
    expect(opened(t.seen).map(([, code]) => code)).toEqual([2]);
  });
});

describe("a choice that ended the player's turn, still playing on the board when the answer comes", () => {
  it("waits like any other on the opponent's turn: the question isn't shown and then taken back", async () => {
    const t = await mounted(0);
    t.move();
    await t.choose(SECOND);
    await advance(300);
    t.turnOf(1);
    await t.boardStill();
    await advance(100);
    expect(opened(t.seen)).toEqual([]);
    // The window closed by itself: the opponent plays on.
    t.move();
    t.answers(THIRD);
    await advance(300);
    await t.boardStill();
    await advance(1000);
    expect(opened(t.seen).map(([, code]) => code)).toEqual([3]);
    expect(t.seen.filter(([, open]) => !open)).toEqual([]);
  });
});

describe("a card's own move right after a question came up", () => {
  const summon = { drop: { code: 2, zone: null, faceDown: false } };
  it.each([["a pick from its menu", {}], ["a double-click", summon]])("%s counts once the question could be read", async (_label, how) => {
    const t = await mounted(0);
    await t.choose(SECOND);
    await advance(ROUND_TRIP_MS + 40);
    const before = t.chosen();
    await t.card(how);
    expect(t.chosen()).toBe(before);
    await advance(500);
    await t.card(how);
    expect(t.chosen()).toBe(before + 1);
  });

  it("a drag counts at once", async () => {
    const t = await mounted(0);
    await t.choose(SECOND);
    await advance(ROUND_TRIP_MS + 40);
    const before = t.chosen();
    await t.card({ ...summon, dragged: true });
    expect(t.chosen()).toBe(before + 1);
  });
});

describe("a question that is gone when the board is still", () => {
  it.each([
    ["their turn", 1, 1500], ["the player's own turn", 0, 1500],
    ["their turn, the move came just before", 1, 50], ["the player's own turn, the move came just before", 0, 50],
  ])("is never shown and then taken back (%s)", async (_label, turnPlayer, stillAfter) => {
    const t = await mounted(turnPlayer);
    t.move();
    await t.choose(SECOND);
    // The window closed by itself and the duel went on; the board still plays the move before it.
    await advance(1010);
    t.move();
    t.answers(THIRD);
    await advance(stillAfter);
    await t.boardStill();
    await advance(1000);
    expect(opened(t.seen).map(([, code]) => code)).toEqual([3]);
    expect(t.seen.filter(([, open]) => !open)).toEqual([]);
  });

  it("is dropped by the backstop too, when nothing says that the board is still", async () => {
    const t = await mounted(1);
    t.move();
    await t.choose(SECOND);
    await advance(400);
    t.move();
    t.answers(nothing);
    await advance(1500);
    await t.boardStill({ says: false });
    await advance(1000);
    expect(opened(t.seen)).toEqual([]);
  });
});
