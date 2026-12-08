import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBus } from "../scripts/event-bus";
import {
  DECIDING_DELAY_MS,
  LOCAL_DECISION_EVENT,
  localDecisionOpen,
  opponentDecidingShown,
  watchLocalDeciding,
  type LocalDecisionInputs,
} from "./local-deciding";

const prompt: LocalDecisionInputs = {
  enabled: true, gameActive: true, isActive: true, busy: false,
  pending: "prompt", promptShown: true, chainRows: 0, botDuel: true, isLocalTurn: true,
};
const chain = (respond: LocalDecisionInputs["respond"], patch: Partial<LocalDecisionInputs> = {}): LocalDecisionInputs =>
  ({ ...prompt, pending: "chain", promptShown: false, respond, chainRows: 1, ...patch });

describe("localDecisionOpen (the boundary)", () => {
  it("is open for an effect's prompt on screen (card / zone / option / position / yes-no / attack target)", () => {
    expect(localDecisionOpen(prompt)).toBe(true);
    expect(localDecisionOpen({ ...prompt, isLocalTurn: false })).toBe(true);
  });

  it("is open for a chain response with a card to chain (the 'Chain another card or effect?' dialog)", () => {
    expect(localDecisionOpen(chain({ chainLength: 1 }))).toBe(true);
    expect(localDecisionOpen(chain({ chainLength: 0, responding: true }))).toBe(true);
    expect(localDecisionOpen(chain({ chainLength: 0, forced: true }))).toBe(true);
    // An open window on the bot's turn: the bot is paused for us.
    expect(localDecisionOpen(chain({ chainLength: 0 }, { isLocalTurn: false }))).toBe(true);
  });

  it("is not open for our own turn's idle menu or Battle Phase menu", () => {
    expect(localDecisionOpen({ ...prompt, pending: "idle", promptShown: false })).toBe(false);
    expect(localDecisionOpen({ ...prompt, pending: "battle", promptShown: false })).toBe(false);
  });

  it("is not open for an open game state on our own turn (it stays in the panel)", () => {
    expect(localDecisionOpen(chain({ chainLength: 0 }, { isLocalTurn: true }))).toBe(false);
  });

  it("a bluff window (on screen with only Don't respond) is a decision exactly like a real one (item 60)", () => {
    const bluff = chain({ chainLength: 1 }, { chainRows: 0 });
    const real = chain({ chainLength: 1 }, { chainRows: 2 });
    expect(localDecisionOpen(bluff)).toBe(true);
    expect(localDecisionOpen(real)).toBe(true);
    // Indistinguishable: the open/closed signal (what the pill and any relay follow) is the same.
    for (const patch of [{}, { busy: true }, { gameActive: false }, { isLocalTurn: false }]) {
      expect(localDecisionOpen({ ...bluff, ...patch })).toBe(localDecisionOpen({ ...real, ...patch }));
    }
  });

  it("no chain window on screen (bluff off: the server passes it, nothing pending) -> no pill", () => {
    expect(localDecisionOpen(chain({ chainLength: 1 }, { pending: null, chainRows: 0 }))).toBe(false);
  });

  it.each([
    ["the prompt was answered", { promptShown: false }],
    ["a choice is in flight / the result is held for the board", { busy: true }],
    ["the panel's result is stale or unavailable", { isActive: false }],
    ["the panel is off (no Assisted Mode, a spectator)", { enabled: false }],
    ["the game is over", { gameActive: false }],
  ])("closes when %s", (_why, patch) => {
    expect(localDecisionOpen({ ...prompt, ...patch })).toBe(false);
  });
});

describe("watchLocalDeciding", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const events = new EventBus<{ [LOCAL_DECISION_EVENT]: (p: { open: boolean }) => void }>();
    const changes: boolean[] = [];
    const stop = watchLocalDeciding(events as never, (shown) => changes.push(shown));
    const send = (open: boolean) => events.dispatch(LOCAL_DECISION_EVENT, { open });
    return { changes, stop, send };
  };

  it("shows once the question has stayed up, hides at once when it is answered", () => {
    const { changes, send } = setup();
    send(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS - 1);
    expect(changes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(changes).toEqual([true]);
    send(false);
    expect(changes).toEqual([true, false]);
  });

  it("never flashes for a window closed before the delay (passed by itself, replaced)", () => {
    const { changes, send } = setup();
    send(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS / 2);
    send(false);
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 4);
    expect(changes).toEqual([]);
  });

  it("stays shown (no flicker) across a re-sent open", () => {
    const { changes, send } = setup();
    send(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS);
    send(true);
    vi.advanceTimersByTime(DECIDING_DELAY_MS);
    expect(changes).toEqual([true]);
  });

  it("stops listening when stopped", () => {
    const { changes, send, stop } = setup();
    send(true);
    stop();
    vi.advanceTimersByTime(DECIDING_DELAY_MS * 2);
    expect(changes).toEqual([]);
  });
});

describe("opponentDecidingShown (PvP, from priority)", () => {
  const base = { isPlayerClient: true, gameActive: true, turn: 3, isLocalTurn: true, hasPriority: false, options: {} };

  it("shows while the opponent holds priority in our turn", () => {
    expect(opponentDecidingShown(base)).toBe(true);
  });

  it.each([
    ["a bot duel (the bot keeps 'Bot is thinking')", { options: { botDuel: true } }],
    ["solo", { options: { solo: true } }],
    ["controlling both sides", { options: { controlOpponentCards: true } }],
    ["a puzzle", { options: { puzzle: true } }],
    ["we hold priority", { hasPriority: true }],
    ["their own turn (they are playing it)", { isLocalTurn: false }],
    ["a spectator", { isPlayerClient: false }],
    ["the game is over", { gameActive: false }],
    ["before the first turn", { turn: 0 }],
  ])("never in %s", (_why, patch) => {
    expect(opponentDecidingShown({ ...base, ...patch })).toBe(false);
  });
});
