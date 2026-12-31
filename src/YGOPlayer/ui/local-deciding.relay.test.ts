import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOClientType } from "ygo-core";

/**
 * A tiny hook runner (no DOM in this package's tests): React's useState / useEffect replaced by
 * slots that re-render the hook synchronously, effects run after each render when deps change.
 */
const harness = vi.hoisted(() => {
  type Effect = { deps?: unknown[]; cleanup?: (() => void) | void };
  const h = {
    states: [] as unknown[],
    effects: [] as Effect[],
    stateIndex: 0,
    effectIndex: 0,
    pending: [] as Array<() => void>,
    render: null as null | (() => void),
    rendering: false,
    useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
      const i = h.stateIndex++;
      if (!(i in h.states)) h.states[i] = typeof init === "function" ? (init as () => T)() : init;
      const set = (v: T | ((p: T) => T)) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(h.states[i] as T) : v;
        if (Object.is(next, h.states[i])) return;
        h.states[i] = next;
        if (!h.rendering) h.render?.();
      };
      return [h.states[i] as T, set];
    },
    useEffect(fn: () => (() => void) | void, deps?: unknown[]) {
      const i = h.effectIndex++;
      const prev = h.effects[i];
      const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, k) => !Object.is(d, prev.deps![k]));
      if (!changed) return;
      h.pending.push(() => {
        if (typeof prev?.cleanup === "function") prev.cleanup();
        h.effects[i] = { deps, cleanup: fn() };
      });
    },
    unmount() {
      for (const e of h.effects) if (typeof e?.cleanup === "function") e.cleanup();
      h.effects = [];
      h.states = [];
      h.render = null;
    },
  };
  return h;
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useState: harness.useState, useEffect: harness.useEffect };
});

import { EventBus } from "../scripts/event-bus";
import type { YGODuelUIEvents } from "../core/YGODuelUIEvents";
import { roomEventFor } from "../core/room-events";
import type { DuelTurnState } from "./use-duel-turn-state";
import {
  DECIDING_DELAY_MS,
  DECIDING_KEEPALIVE_MS,
  DECIDING_RELAY_EVENT,
  DECIDING_STALE_MS,
  DecidingReporter,
  DecidingSender,
  LOCAL_DECISION_EVENT,
  RELAY_DECISION_EVENT,
  relayDecisionOpen,
  localDecisionOpen,
  type LocalDecisionInputs,
  OPPONENT_DECIDING_EVENT,
  OPPONENT_DECIDING_TEXT,
  opponentDecidingMode,
  readDeciding,
  useOpponentDeciding,
  watchOpponentDeciding,
} from "./local-deciding";
import { WAITING_DELAY_MS } from "./components/player-hud/WaitingBanner";

/** Renders `hook` and re-renders it on every state change; returns the latest result. */
function renderHook<T>(hook: () => T): { current: () => T; rerender: () => void; unmount: () => void } {
  let result: T;
  const render = () => {
    harness.stateIndex = 0;
    harness.effectIndex = 0;
    harness.rendering = true;
    result = hook();
    harness.rendering = false;
    while (harness.pending.length) harness.pending.shift()!();
  };
  harness.render = render;
  render();
  return { current: () => result, rerender: render, unmount: () => harness.unmount() };
}

type Bus = EventBus<Pick<YGODuelUIEvents, "local-decision" | "relay-decision" | "opponent-deciding">>;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { harness.unmount(); vi.useRealTimers(); });

describe("duel:deciding wiring", () => {
  it("is a room event dispatched as opponent-deciding, for this room only", () => {
    expect(roomEventFor("duel:deciding", { roomId: "r1", deciding: true }, "r1")).toBe(OPPONENT_DECIDING_EVENT);
    expect(roomEventFor("duel:deciding", { roomId: "r2", deciding: true }, "r1")).toBeNull();
    expect(DECIDING_RELAY_EVENT).toBe("duel:deciding");
  });

  it("reads the boolean only, defensively", () => {
    expect(readDeciding({ roomId: "r1", deciding: true })).toBe(true);
    expect(readDeciding({ deciding: false })).toBe(false);
    expect(readDeciding({ deciding: "true" })).toBeNull();
    expect(readDeciding(null)).toBeNull();
  });
});

describe("DecidingSender (coalesced like zone viewing)", () => {
  it("sends an open only once it held DECIDING_DELAY_MS, and the close at once", () => {
    const send = vi.fn();
    const sender = new DecidingSender(send);
    sender.update(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenLastCalledWith(true);
    sender.update(true);
    expect(send).toHaveBeenCalledTimes(1);
    sender.update(false);
    expect(send).toHaveBeenLastCalledWith(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("a window auto-passed or answered quickly sends nothing", () => {
    const send = vi.fn();
    const sender = new DecidingSender(send);
    for (let i = 0; i < 10; i++) { sender.update(true); vi.advanceTimersByTime(100); sender.update(false); }
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 2);
    expect(send).not.toHaveBeenCalled();
  });

  it("re-sends an open question every DECIDING_KEEPALIVE_MS; dispose (unmount) closes it once", () => {
    const send = vi.fn();
    const sender = new DecidingSender(send);
    sender.update(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS + DECIDING_KEEPALIVE_MS * 2);
    expect(send.mock.calls).toEqual([[true], [true], [true]]);
    sender.dispose();
    expect(send).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(DECIDING_KEEPALIVE_MS * 2);
    sender.dispose();
    expect(send).toHaveBeenCalledTimes(4);
  });
});

describe("DecidingReporter (the sending side)", () => {
  const seat = (controlCards: boolean) => ({ settings: { controlCards } });
  const duelWith = (options: Record<string, unknown>, roomId: string | null = "r1", fields = [seat(true), seat(false)]) => {
    const events: Bus = new EventBus();
    const send = vi.fn(() => true);
    const duel = {
      client: { type: YGOClientType.PLAYER },
      config: {},
      events,
      fields,
      ygo: { options },
      serverActions: { room: { id: () => roomId, send } },
    } as any;
    return { duel, events, send };
  };

  it("sends { deciding } from the options panel's relay-decision events, false on answer and on unmount", () => {
    const { duel, events, send } = duelWith({});
    const view = renderHook(() => DecidingReporter({ duel }));
    events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS);
    expect(send).toHaveBeenLastCalledWith("duel:deciding", { deciding: true });
    events.dispatch(RELAY_DECISION_EVENT, { open: false });
    expect(send).toHaveBeenLastCalledWith("duel:deciding", { deciding: false });
    events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS);
    view.unmount();
    expect(send).toHaveBeenLastCalledWith("duel:deciding", { deciding: false });
    // Only the boolean: no question, options or cards.
    for (const call of send.mock.calls as unknown as Array<[string, Record<string, unknown>]>) expect(Object.keys(call[1])).toEqual(["deciding"]);
  });

  it.each([
    ["a bot duel", { botDuel: true }],
    ["a solo room", { solo: true }],
    ["a puzzle", { puzzle: { id: 1 } }],
    ["a room where one player plays both sides", { controlOpponentCards: true }, [seat(true), seat(true)]],
  ])("sends nothing in %s", (_label, options, fields?: ReturnType<typeof seat>[]) => {
    const { duel, events, send } = duelWith(options, "r1", fields);
    renderHook(() => DecidingReporter({ duel }));
    events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 2);
    expect(send).not.toHaveBeenCalled();
  });

  it("two people's room (the server says controlOpponentCards there too): only a card name to declare is sent", () => {
    const { duel, events, send } = duelWith({ controlOpponentCards: true });
    renderHook(() => DecidingReporter({ duel }));
    // Any other question could tell that they hold an answer.
    events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_KEEPALIVE_MS * 2);
    events.dispatch(RELAY_DECISION_EVENT, { open: false });
    expect(send).not.toHaveBeenCalled();
    events.dispatch(RELAY_DECISION_EVENT, { open: true, cardName: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS);
    expect(send.mock.calls).toEqual([["duel:deciding", { deciding: true }]]);
    // The next question follows without a gap: the sign ends with the name.
    events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_KEEPALIVE_MS * 2);
    expect(send.mock.calls).toEqual([["duel:deciding", { deciding: true }], ["duel:deciding", { deciding: false }]]);
  });

  it("sends nothing outside a server room, or for a spectator", () => {
    const local = duelWith({}, null);
    renderHook(() => DecidingReporter({ duel: local.duel }));
    local.events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 2);
    expect(local.send).not.toHaveBeenCalled();
    harness.unmount();
    const spectator = duelWith({});
    spectator.duel.client = { type: YGOClientType.SPECTATOR };
    renderHook(() => DecidingReporter({ duel: spectator.duel }));
    spectator.events.dispatch(RELAY_DECISION_EVENT, { open: true });
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 2);
    expect(spectator.send).not.toHaveBeenCalled();
  });
});

describe("watchOpponentDeciding (the receiving side)", () => {
  it("follows open / close, drops a stale open, a keepalive keeps it", () => {
    const bus: Bus = new EventBus();
    const changes: boolean[] = [];
    const stop = watchOpponentDeciding(bus, (d) => changes.push(d));
    bus.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true });
    bus.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: false });
    expect(changes).toEqual([true, false]);
    bus.dispatch(OPPONENT_DECIDING_EVENT, { deciding: true });
    vi.advanceTimersByTime(DECIDING_KEEPALIVE_MS);
    bus.dispatch(OPPONENT_DECIDING_EVENT, { deciding: true });
    vi.advanceTimersByTime(DECIDING_STALE_MS - 1);
    expect(changes.at(-1)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(changes.at(-1)).toBe(false);
    stop();
    bus.dispatch(OPPONENT_DECIDING_EVENT, { deciding: true });
    bus.dispatch(OPPONENT_DECIDING_EVENT, { deciding: "yes" });
    expect(changes.at(-1)).toBe(false);
  });
});

describe("the opponent's pill follows the signal, and falls back without it", () => {
  const turn = (patch: Partial<DuelTurnState> = {}): DuelTurnState => ({
    turn: 3, turnPlayer: 0, turnPriority: 0, phase: "Main Phase 1",
    isPlayerClient: true, isLocalTurn: true, hasPriority: true, ...patch,
  });
  const setup = (options: Record<string, unknown> = {}) => {
    const events: Bus = new EventBus();
    const duel = { isGameActive: true, events, ygo: { options } } as any;
    let state = turn();
    const view = renderHook(() => useOpponentDeciding(duel, state));
    return { events, view, setState: (s: DuelTurnState) => { state = s; view.rerender(); } };
  };

  it("no signal yet (an older client): today's priority rule, after the waiting banner's delay", () => {
    const { view, setState } = setup();
    expect(view.current().shown).toBe(false);
    setState(turn({ hasPriority: false, turnPriority: 1 }));
    expect(view.current().shown).toBe(false);
    vi.advanceTimersByTime(WAITING_DELAY_MS);
    expect(view.current()).toEqual({ shown: true, announcement: OPPONENT_DECIDING_TEXT });
    setState(turn());
    expect(view.current().shown).toBe(false);
  });

  it("with the signal: shown at once while it says so, on THEIR turn and inside effects too", () => {
    const { events, view, setState } = setup();
    setState(turn({ isLocalTurn: false, turnPlayer: 1, hasPriority: false, turnPriority: 1 }));
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true });
    expect(view.current()).toEqual({ shown: true, announcement: "Opponent is thinking…" });
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: false });
    expect(view.current()).toEqual({ shown: false, announcement: "" });
  });

  it("says they are choosing a card name when the server says it is about one, and only then", () => {
    const { events, view } = setup();
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true, about: "cardName" });
    expect(view.current()).toEqual({ shown: true, announcement: "Opponent is choosing a card name…" });
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: false });
    expect(view.current()).toEqual({ shown: false, announcement: "" });
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true, about: "something new" });
    expect(view.current().announcement).toBe(OPPONENT_DECIDING_TEXT);
  });

  it("two people's room: the card name shows, \"Opponent is thinking…\" never does, from a signal or from priority", () => {
    const { events, view, setState } = setup({ controlOpponentCards: true });
    setState(turn({ hasPriority: false, turnPriority: 1 }));
    vi.advanceTimersByTime(WAITING_DELAY_MS * 2);
    expect(view.current().shown).toBe(false);
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true });
    vi.advanceTimersByTime(WAITING_DELAY_MS * 2);
    expect(view.current()).toEqual({ shown: false, announcement: "" });
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: true, about: "cardName" });
    expect(view.current()).toEqual({ shown: true, announcement: "Opponent is choosing a card name…" });
    events.dispatch(OPPONENT_DECIDING_EVENT, { roomId: "r1", deciding: false });
    vi.advanceTimersByTime(WAITING_DELAY_MS * 2);
    expect(view.current()).toEqual({ shown: false, announcement: "" });
  });

  it("with the signal: the priority rule no longer shows it (they hold priority but have nothing to decide)", () => {
    const { events, view, setState } = setup();
    events.dispatch(OPPONENT_DECIDING_EVENT, { deciding: false });
    setState(turn({ hasPriority: false, turnPriority: 1 }));
    vi.advanceTimersByTime(WAITING_DELAY_MS * 2);
    expect(view.current().shown).toBe(false);
  });

  it("a stale open falls off after DECIDING_STALE_MS", () => {
    const { events, view } = setup();
    events.dispatch(OPPONENT_DECIDING_EVENT, { deciding: true });
    expect(view.current().shown).toBe(true);
    vi.advanceTimersByTime(DECIDING_STALE_MS);
    expect(view.current().shown).toBe(false);
  });

  it("never in a bot duel, solo room, puzzle, or for a spectator, whatever arrives", () => {
    for (const options of [{ botDuel: true }, { solo: true }, { puzzle: {} }, { controlOpponentCards: true }]) {
      expect(opponentDecidingMode(true, { isPlayerClient: true, gameActive: true, turn: 3, isLocalTurn: false, hasPriority: false, options })).toEqual({ deciding: false, immediate: true });
    }
    expect(opponentDecidingMode(true, { isPlayerClient: false, gameActive: true, turn: 3, isLocalTurn: false, hasPriority: false, options: {} }).deciding).toBe(false);
    expect(opponentDecidingMode(true, { isPlayerClient: true, gameActive: false, turn: 3, isLocalTurn: false, hasPriority: false, options: {} }).deciding).toBe(false);
  });
});

describe("option C: every question that reaches us is relayed, a bluff window exactly like a real one", () => {
  const base: LocalDecisionInputs = {
    enabled: true, gameActive: true, isActive: true, busy: false, pending: "chain", promptShown: false,
    chainRows: 0, botDuel: false, isLocalTurn: false, respond: { chainLength: 0, forced: false, responding: false },
  };
  // As the engine offers them in PvP (socket assistedPvp.e2e "whether Bob gets the chain window").
  const real: LocalDecisionInputs = { ...base, chainRows: 1, respond: { chainLength: 1, forced: false, responding: true } };
  const bluff: LocalDecisionInputs = { ...base, respond: { chainLength: 1, forced: false, responding: false } };
  const openReal: LocalDecisionInputs = { ...base, chainRows: 1, respond: { chainLength: 0, forced: false, responding: true } };
  const openBluff: LocalDecisionInputs = base;
  const prompt: LocalDecisionInputs = { ...base, pending: "prompt", promptShown: true, respond: undefined };

  /** Replays what the options panel dispatches for `window` (both events), then its answer and unmount. */
  const run = (window: LocalDecisionInputs, answerAfterMs: number) => {
    const events: Bus = new EventBus();
    const log: Array<[number, unknown, unknown]> = [];
    const start = Date.now();
    const send = vi.fn((event: string, data: unknown) => { log.push([Date.now() - start, event, data]); return true; });
    const duel = { client: { type: YGOClientType.PLAYER }, config: {}, events, ygo: { options: {} }, serverActions: { room: { id: () => "r1", send } } } as any;
    const view = renderHook(() => DecidingReporter({ duel }));
    const dispatch = (w: LocalDecisionInputs) => {
      events.dispatch(LOCAL_DECISION_EVENT, { open: localDecisionOpen(w) });
      events.dispatch(RELAY_DECISION_EVENT, { open: relayDecisionOpen(w) });
    };
    dispatch(window);
    vi.advanceTimersByTime(answerAfterMs);
    dispatch({ ...window, busy: true });
    vi.advanceTimersByTime(DECIDING_KEEPALIVE_MS);
    view.unmount();
    return log;
  };
  const EMITTED = [
    [DECIDING_DELAY_MS, "duel:deciding", { deciding: true }],
    [DECIDING_DELAY_MS + 200, "duel:deciding", { deciding: false }],
  ];

  it.each([
    ["a real window with a response (Ash on Charity)", real],
    ["a bluff window with only Don't respond", bluff],
    ["an open window (no chain yet) with a response", openReal],
    ["an open bluff window with nothing", openBluff],
    ["an effect prompt", prompt],
  ])("%s emits duel:deciding, in either turn", (_label, w) => {
    for (const isLocalTurn of [false, true]) expect(run({ ...w, isLocalTurn }, DECIDING_DELAY_MS + 200)).toEqual(EMITTED);
  });

  it("a real and a bluff window give the identical sequence (events, timing, payload), answered fast or slow", () => {
    for (const answerAfterMs of [100, DECIDING_DELAY_MS + 200, DECIDING_KEEPALIVE_MS + 1000]) {
      expect(run(bluff, answerAfterMs)).toEqual(run(real, answerAfterMs));
      expect(run(openBluff, answerAfterMs)).toEqual(run(openReal, answerAfterMs));
    }
    expect(run(bluff, 100)).toEqual([]);
  });

  it("nothing for the idle / Battle Phase menu, or a prompt not on screen", () => {
    for (const w of [{ ...base, pending: "idle" }, { ...base, pending: "battle" }, { ...prompt, promptShown: false }]) {
      expect(run(w, DECIDING_DELAY_MS * 2)).toEqual([]);
    }
  });
});
