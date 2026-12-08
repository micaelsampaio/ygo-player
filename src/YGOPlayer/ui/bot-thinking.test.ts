import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOClientType, YGOPlayerRemoteActions } from "ygo-core";
import { EventBus } from "../scripts/event-bus";
import { YGOPerspective } from "../core/YGOPerspective";
import { BOT_THINKING_QUIET_MS, BOT_THINKING_TEXT, botThinkingShown, humanWindowOpen, watchBotThinking, type BotThinkingInputs, type BotThinkingState } from "./bot-thinking";

const base: BotThinkingInputs = { botDuel: true, seated: true, gameActive: true, botTurn: true, humanWindow: false, busy: false, quietMs: BOT_THINKING_QUIET_MS, signalled: false };

describe("botThinkingShown", () => {
  it("shows on the bot's turn once the board has been still", () => {
    expect(botThinkingShown(base)).toBe(true);
    expect(botThinkingShown({ ...base, quietMs: BOT_THINKING_QUIET_MS - 1 })).toBe(false);
  });

  it("shows at once on the bot's Thinking signal", () => {
    expect(botThinkingShown({ ...base, quietMs: 0, signalled: true })).toBe(true);
  });

  it.each([
    ["not a bot duel", { botDuel: false }],
    ["a spectator or replay", { seated: false }],
    ["the game is over", { gameActive: false }],
    ["the human's own turn", { botTurn: false }],
    ["the human has a window or a choice", { humanWindow: true }],
    ["a move is playing", { busy: true }],
  ])("never when %s", (_why, patch) => {
    expect(botThinkingShown({ ...base, signalled: true, ...patch })).toBe(false);
  });
});

describe("humanWindowOpen", () => {
  it("is a chain window or a choice, not idle options", () => {
    expect(humanWindowOpen({ available: true, pending: "chain" } as never)).toBe(true);
    expect(humanWindowOpen({ available: true, pending: "prompt" } as never)).toBe(true);
    expect(humanWindowOpen({ available: true, pending: "idle" } as never)).toBe(false);
    expect(humanWindowOpen({ available: false } as never)).toBe(false);
    expect(humanWindowOpen(null)).toBe(false);
  });

  it("is not a window the human already answered", () => {
    expect(humanWindowOpen({ available: true, pending: "chain" } as never, true)).toBe(false);
    expect(humanWindowOpen({ available: true, pending: "prompt" } as never, true)).toBe(false);
  });
});

function fakeDuel({ botDuel = true, client = YGOClientType.PLAYER } = {}) {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const ygoEvents = new EventBus<Record<string, (...args: never[]) => void>>();
  const events = new EventBus<Record<string, (...args: never[]) => void>>();
  const duel = {
    perspective,
    client: { type: client },
    config: { gameMode: "DUEL" },
    isGameActive: true,
    events,
    assistController: { options: null as unknown },
    ygo: { options: { botDuel }, state: { turn: 1, turnPlayer: 0 }, events: ygoEvents },
  };
  const ygo = (event: string, data?: unknown) => (ygoEvents.dispatch as (e: string, d?: unknown) => void)(event, data);
  const ui = (event: string, data?: unknown) => (events.dispatch as (e: string, d?: unknown) => void)(event, data);
  const botTurn = (turn: number) => {
    duel.ygo.state = { turn, turnPlayer: 1 };
    ygo("set-duel-turn");
  };
  return { duel, ygo, ui, botTurn };
}

describe("watchBotThinking", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function watch(f: ReturnType<typeof fakeDuel>) {
    const states: BotThinkingState[] = [];
    const stop = watchBotThinking(f.duel as never, (s) => states.push(s));
    const last = () => states[states.length - 1] ?? { shown: false, announcement: "" };
    return { states, stop, last };
  }

  it("shows after a still moment on the bot's turn, hides on its next move", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    expect(w.last().shown).toBe(false);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    expect(w.last()).toEqual({ shown: true, announcement: BOT_THINKING_TEXT });
    f.ygo("new-log", {});
    expect(w.last().shown).toBe(false);
    w.stop();
  });

  it("shows at once on the bot's Thinking signal, not on the human's own", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    f.ygo("player-remote-action", { action: YGOPlayerRemoteActions.Thinking, player: 0 });
    expect(w.last().shown).toBe(false);
    f.ygo("player-remote-action", { action: YGOPlayerRemoteActions.Thinking, player: 1 });
    expect(w.last().shown).toBe(true);
    w.stop();
  });

  it("stays hidden while a move plays, and counts the still moment from its end", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    f.ui("disable-game-actions");
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
    expect(w.last().shown).toBe(false);
    f.ui("commands-process-completed");
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS - 100);
    expect(w.last().shown).toBe(false);
    vi.advanceTimersByTime(100);
    expect(w.last().shown).toBe(true);
    w.stop();
  });

  it("hides when the bot's turn pauses for the human's window, and comes back once answered", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    expect(w.last().shown).toBe(true);
    f.duel.assistController.options = { available: true, pending: "chain" };
    f.ui("assist-options");
    expect(w.last().shown).toBe(false);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
    expect(w.last().shown).toBe(false);
    f.duel.assistController.options = { available: false };
    f.ui("assist-options");
    // The window closing is a move: the still moment counts from it.
    expect(w.last().shown).toBe(false);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    expect(w.last().shown).toBe(true);
    w.stop();
  });

  it("comes back once the human answered the window, though the options still show it (item 65)", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    const controller = f.duel.assistController as { options: unknown; answered?: boolean };
    controller.options = { available: true, pending: "chain" };
    f.ui("assist-options");
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
    expect(w.last().shown).toBe(false);
    // Don't respond sent: no duel event, the next query waits for the bot's search.
    controller.answered = true;
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS - 300);
    expect(w.last().shown).toBe(false);
    vi.advanceTimersByTime(600);
    expect(w.last().shown).toBe(true);
    w.stop();
  });

  it("never shows on the human's turn", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.duel.ygo.state = { turn: 3, turnPlayer: 0 };
    f.ygo("set-duel-turn");
    f.ygo("player-remote-action", { action: YGOPlayerRemoteActions.Thinking, player: 1 });
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
    expect(w.states.every((s) => !s.shown)).toBe(true);
    w.stop();
  });

  it("hides when the bot hands the turn back", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    expect(w.last().shown).toBe(true);
    f.duel.ygo.state = { turn: 3, turnPlayer: 0 };
    f.ygo("set-duel-turn");
    expect(w.last()).toEqual({ shown: false, announcement: "" });
    w.stop();
  });

  it("is announced once per bot turn", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    f.ygo("new-log", {});
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    f.ygo("new-log", {});
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    // Shown three times in turn 2, the live text set once and kept.
    expect(w.states.filter((s) => s.shown)).toHaveLength(3);
    expect(new Set(w.states.map((s) => s.announcement))).toEqual(new Set([BOT_THINKING_TEXT]));
    f.botTurn(4);
    expect(w.last().announcement).toBe("");
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    expect(w.last().announcement).toBe(BOT_THINKING_TEXT);
    w.stop();
  });

  it("hides when the duel ends", () => {
    const f = fakeDuel();
    const w = watch(f);
    f.botTurn(2);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS);
    f.duel.isGameActive = false;
    f.ui("render-ui");
    expect(w.last().shown).toBe(false);
    w.stop();
  });

  it("follows nothing outside a bot duel or for a spectator", () => {
    for (const f of [fakeDuel({ botDuel: false }), fakeDuel({ client: YGOClientType.SPECTATOR })]) {
      const w = watch(f);
      f.botTurn(2);
      vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
      expect(w.states).toHaveLength(0);
      w.stop();
    }
  });

  it("stops following once stopped", () => {
    const f = fakeDuel();
    const w = watch(f);
    w.stop();
    f.botTurn(2);
    vi.advanceTimersByTime(BOT_THINKING_QUIET_MS * 3);
    expect(w.states).toHaveLength(0);
  });
});
