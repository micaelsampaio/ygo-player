import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType, YGOPlayerState } from "ygo-core";
import { YGOPerspective } from "../../../core/YGOPerspective";
import { YGOAssistController } from "../../../core/YGOAssistController";
import { EventBus } from "../../../scripts/event-bus";
import { BOT_THINKING_QUIET_MS } from "../../bot-thinking";
import { DECIDING_DELAY_MS } from "../../local-deciding";
import { WAITING_DELAY_MS } from "./WaitingBanner";
import { PlayerHUD } from "./PlayerHUD";
import { findAll, installMiniDom, type MiniElement } from "./mini-dom.test-helper";

/**
 * Page level (item 65): both real plates mounted with react-dom, the real watchers (bot thinking,
 * our Thinking…, the PvP opponent's) and the real YGOAssistController, on a fake duel. The pill
 * states the player sees, all in one place.
 */

type Bus = EventBus<Record<string, (...args: never[]) => void>>;

function fakeDuel({ botDuel = true, turnPlayer = 1, turnPriority = 1 } = {}) {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const fields = ["ivoribeiro", botDuel ? "Bot" : "Soldaat G"].map((name) => ({ state: YGOPlayerState.IDLE, player: { name }, lp: 8000 }));
  const events: Bus = new EventBus();
  const ygoEvents: Bus = new EventBus();
  // The engine's lock: on the bot's turn a query waits for its search (resolved by hand here).
  const queries: Array<(r: unknown) => void> = [];
  const choices: Array<(r: unknown) => void> = [];
  const host = {
    events,
    assist: {
      query: () => new Promise((resolve) => queries.push(resolve)),
      choose: () => new Promise((resolve) => choices.push(resolve)),
    },
  };
  const assistController = new YGOAssistController(host as never);
  const duel = {
    perspective,
    client: { type: YGOClientType.PLAYER },
    config: { gameMode: "DUEL" },
    isGameActive: true,
    events,
    core: { timeScale: 1 },
    assistController,
    ygo: {
      getField: (p: number) => fields[p],
      options: { botDuel },
      state: { turn: 3, turnPlayer, turnPriority, phase: "Main Phase 1" },
      events: ygoEvents,
    },
  };
  const ui = (event: string, data?: unknown) => (events.dispatch as (e: string, d?: unknown) => void)(event, data);
  const ygo = (event: string, data?: unknown) => (ygoEvents.dispatch as (e: string, d?: unknown) => void)(event, data);
  return { duel, assistController, queries, choices, ui, ygo };
}

let dom: ReturnType<typeof installMiniDom>;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  dom = installMiniDom();
});
afterEach(() => {
  act(() => root?.unmount());
  dom.restore();
  vi.useRealTimers();
});

function mount(duel: unknown) {
  root = createRoot(dom.container as never);
  act(() => root.render(<>
    <PlayerHUD duel={duel as never} player={0} visible />
    <PlayerHUD duel={duel as never} player={1} visible />
  </>));
}

/** The pills shown right now, as "testid:text". */
function pills(): string[] {
  return findAll(dom.container as never, (el: MiniElement) => el.className.split(" ").includes("ygo-bot-thinking-shown"))
    .map((el) => `${el.getAttribute("data-testid")}:${el.textContent}`);
}
/** Which plate (0 ours, 1 theirs) carries a pill with this test id. */
function plateOf(testId: string): number | null {
  const plates = findAll(dom.container as never, (el: MiniElement) => el.className.startsWith("ygo-player-hud ygo-player-"));
  const i = plates.findIndex((p) => findAll(p, (el) => el.getAttribute("data-testid") === testId && el.className.includes("ygo-bot-thinking-shown")).length > 0);
  return i < 0 ? null : i;
}
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("PlayerHUD pills, page level (item 65)", () => {
  it("(1) bot duel, the bot's turn, the board still: 'Bot is thinking' on the bot's plate", () => {
    const f = fakeDuel();
    mount(f.duel);
    expect(pills()).toEqual([]);
    advance(BOT_THINKING_QUIET_MS);
    expect(pills()).toEqual(["bot-thinking:Bot is thinking"]);
    expect(plateOf("bot-thinking")).toBe(1);
    // A board move hides it.
    act(() => f.ygo("new-log", {}));
    expect(pills()).toEqual([]);
  });

  it("(2) our prompt open on the bot's turn: our 'Thinking…', the bot pill hidden", async () => {
    const f = fakeDuel();
    mount(f.duel);
    advance(BOT_THINKING_QUIET_MS);
    expect(pills()).toEqual(["bot-thinking:Bot is thinking"]);
    // The engine asks us (the panel publishes the options and says a decision is open).
    void f.assistController.query();
    f.queries.shift()!({ available: true, pending: "prompt", prompt: { type: "select_card" } });
    await flush();
    act(() => f.ui("local-decision", { open: true }));
    advance(DECIDING_DELAY_MS);
    expect(pills()).toEqual(["local-deciding:Thinking"]);
    expect(plateOf("local-deciding")).toBe(0);
    advance(BOT_THINKING_QUIET_MS * 4);
    expect(pills()).toEqual(["local-deciding:Thinking"]);
  });

  it("(3) PvP, our turn, priority with the opponent: 'Opponent is thinking…' on their plate", () => {
    const f = fakeDuel({ botDuel: false, turnPlayer: 0, turnPriority: 1 });
    mount(f.duel);
    expect(pills()).toEqual([]);
    advance(WAITING_DELAY_MS);
    expect(pills()).toEqual(["opponent-deciding:Opponent is thinking"]);
    expect(plateOf("opponent-deciding")).toBe(1);
  });

  it("PvP, the opponent declares a card name: short on their plate, the full sentence for a screen reader", () => {
    const f = fakeDuel({ botDuel: false });
    mount(f.duel);
    act(() => f.ui("opponent-deciding", { deciding: true, about: "cardName" }));
    expect(pills()).toEqual(["opponent-deciding:Choosing a card"]);
    expect(plateOf("opponent-deciding")).toBe(1);
    expect(dom.container.textContent).toContain("Opponent is choosing a card name…");
    act(() => f.ui("opponent-deciding", { deciding: true }));
    expect(pills()).toEqual(["opponent-deciding:Opponent is thinking"]);
  });

  it("(bluff) a window answered on the bot's turn: 'Bot is thinking' while the bot searches, though the next query waits on its lock", async () => {
    const f = fakeDuel();
    mount(f.duel);
    // Bluff chain stops: a window at the bot's step (nothing to chain, Don't respond only).
    void f.assistController.query();
    f.queries.shift()!({ available: true, pending: "chain", respond: { chainLength: 0 }, options: [] });
    await flush();
    act(() => f.ui("local-decision", { open: true }));
    advance(DECIDING_DELAY_MS);
    // The window really waits on us: our pill, not the bot's.
    expect(pills()).toEqual(["local-deciding:Thinking"]);
    advance(BOT_THINKING_QUIET_MS * 2);
    expect(pills()).toEqual(["local-deciding:Thinking"]);
    // Don't respond: the answer goes out, the panel's decision closes, it asks again; the server
    // acks at once but the new query waits for the bot's search (up to a minute on prod).
    const answer = f.assistController.choose({ commandType: "Pass", data: {} });
    act(() => f.ui("local-decision", { open: false }));
    f.choices.shift()!({ success: true });
    await answer;
    void f.assistController.query();
    await flush();
    expect(f.queries).toHaveLength(1);
    expect(f.assistController.options).toMatchObject({ pending: "chain" });
    // Not at once (the bot may move right away), but after the usual still moment.
    advance(BOT_THINKING_QUIET_MS - 300);
    expect(pills()).toEqual([]);
    advance(600);
    expect(pills()).toEqual(["bot-thinking:Bot is thinking"]);
    expect(plateOf("bot-thinking")).toBe(1);
    // The bot's next step puts the next window up: the bot pill goes, ours comes.
    f.queries.shift()!({ available: true, pending: "chain", respond: { chainLength: 1 }, options: [] });
    await flush();
    act(() => f.ui("local-decision", { open: true }));
    expect(pills()).toEqual([]);
    advance(DECIDING_DELAY_MS);
    expect(pills()).toEqual(["local-deciding:Thinking"]);
  });
});
