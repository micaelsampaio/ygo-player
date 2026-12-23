import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType } from "ygo-core";
import { YGOPerspective } from "../../core/YGOPerspective";
import { YGOAssistController } from "../../core/YGOAssistController";
import { EventBus } from "../../scripts/event-bus";
import { DECIDING_DELAY_MS, DECIDING_KEEPALIVE_MS, DecidingReporter } from "../local-deciding";
import { installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";

/**
 * What the other duelist is sent (duel:deciding, item 58b, option C) while a question waits here:
 * the real panel and reporter, on a fake duel between two people. The zone question's line, a miss
 * beside the zones and a menu opened over it are this player's own business: nothing of them is sent.
 */

type Bus = EventBus<Record<string, (...args: never[]) => void>>;

const idle = { available: true, pending: "idle", options: { summonable: [], spSummon: [], reposition: [], mset: [], sset: [], activatable: [], toBattle: false, toEnd: true } };
const zone = { available: true, pending: "prompt", prompt: { player: 0, msg: 18, kind: "place", count: 1, flag: 0xffffffff & ~(1 << 2) & ~(1 << 3) } };
const yesNo = { available: true, pending: "prompt", prompt: { player: 0, msg: 13, kind: "yesno" } };
const ref = (code: number) => ({ code, ctrl: 0, loc: 8, seq: 0 });
/** A chain window on their activation: with a card to chain, or (bluff) with only Don't respond. */
const chain = (code: number | null) => ({
  available: true, pending: "chain",
  respond: { activatable: code === null ? [] : [ref(code)], canPass: true, forced: false, chainLength: 1, responding: code !== null, chain: [ref(99)] },
});

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.useRealTimers(); });

const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); await flush(); };

async function sentFor(question: unknown, during?: (t: { ui(event: string, data?: unknown): void; render(boardTaken: boolean): void }) => Promise<void>) {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const events: Bus = new EventBus();
  const sent: Array<[number, string, unknown]> = [];
  let answer: unknown = idle;
  const assist = { query: vi.fn(async () => answer), choose: vi.fn(async () => ({ ok: true })) };
  const assistController = new YGOAssistController({ events, assist } as never);
  let start = 0;
  const field = { hand: [], monsterZone: [], spellTrapZone: [], graveyard: [], banishedZone: [], extraDeck: [], mainDeck: [] };
  const coach = { available: false, enabled: false, preview: { status: "idle" } };
  const duel = {
    coachController: { getState: () => coach, subscribe: () => () => undefined },
    perspective, events, assist, assistController,
    client: { type: YGOClientType.PLAYER },
    config: { gameMode: "DUEL", options: {} },
    isGameActive: true,
    commands: { isBusy: () => false, isPlaying: () => false, isProcessing: () => false, events: new EventBus() },
    settings: { getConfigFromPath: () => undefined, setConfigFromPath: vi.fn(), events: new EventBus() },
    actionManager: { clearAction: vi.fn(), isIdle: () => true, onIdle: () => () => undefined },
    gameController: { getComponent: () => undefined },
    globalHotKeysManager: { on: () => () => undefined },
    logger: { warn: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() },
    fields: [],
    serverActions: { room: { id: () => "r1", send: (event: string, data: unknown) => { sent.push([Date.now() - start, event, data]); return true; } } },
    ygo: { options: { assistedMode: true }, events: new EventBus(), duelLog: { logs: [] }, state: { turn: 3, turnPlayer: 0, turnPriority: 0, phase: "Main Phase 1", chain: [{ link: 1, id: 99 }], fields: [field, field], getCardData: () => undefined }, getField: () => field },
  };
  const ui = (event: string, data?: unknown) => act(() => (events.dispatch as (e: string, d?: unknown) => void)(event, data));
  const render = (boardTaken: boolean) => act(() => root.render(<><DecidingReporter duel={duel as never} /><AssistedOptionsPanel duel={duel as never} boardTaken={boardTaken} /></>));
  root = createRoot(dom.container as never);
  render(false);
  await advance(5000);
  // Only this player's own settings went to the server so far.
  expect(sent.filter(([, event]) => event !== "duel:preferences:set")).toEqual([]);
  sent.length = 0;
  answer = question;
  start = Date.now();
  await act(async () => { void assistController.query(); });
  await flush();
  await during?.({ ui, render });
  return { sent, assistController };
}

/** The question stays up `openMs` (with `during` going on), then it is answered. */
async function sequence(question: unknown, openMs: number, during?: Parameters<typeof sentFor>[1]) {
  let ui!: (event: string, data?: unknown) => void;
  const { sent } = await sentFor(question, async (t) => { ui = t.ui; await during?.(t); });
  await advance(openMs - (during ? BUSY_MS : 0));
  ui("assist-choice-start");
  await advance(DECIDING_KEEPALIVE_MS + 1000);
  return sent;
}

const BUSY_MS = 400;
/** What a player does beside the question: misses the zones, opens a card's menu and closes it. */
const besideTheZones = async ({ ui, render }: { ui(event: string, data?: unknown): void; render(boardTaken: boolean): void }) => {
  ui("clear-ui-action");
  await advance(BUSY_MS / 2);
  render(true);
  await advance(BUSY_MS / 2);
  render(false);
  ui("clear-ui-action");
  await flush();
};

const OPEN_MS = 2000;
const EXPECTED = [
  [DECIDING_DELAY_MS, "duel:deciding", { deciding: true }],
  [OPEN_MS, "duel:deciding", { deciding: false }],
];

describe("what the opponent is sent while a zone is asked for (item 58b)", () => {
  it("one open and one close, the boolean only: no zone, no card, no list", async () => {
    expect(await sequence(zone, OPEN_MS)).toEqual(EXPECTED);
  });

  it("a miss beside the zones and a menu opened over the question send nothing more", async () => {
    expect(await sequence(zone, OPEN_MS, besideTheZones)).toEqual(EXPECTED);
  });

  it.each([
    ["another effect question", yesNo],
    ["a chain window with a card to chain", chain(7)],
    ["a bluff window with only Don't respond", chain(null)],
  ])("%s sends exactly the same", async (_label, question) => {
    expect(await sequence(question, OPEN_MS)).toEqual(EXPECTED);
  });
});
