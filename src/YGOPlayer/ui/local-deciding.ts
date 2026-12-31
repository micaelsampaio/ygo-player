import { playsBothSides } from "../domain/plays-both-sides";
import { useEffect, useState } from "react";
import type { YGODuel } from "../core/YGODuel";
import { chainDialogFor } from "./menus/chain-dialog-rule";
import type { BotThinkingState } from "./bot-thinking";
import { isSeatedPlayer, type DuelTurnState } from "./use-duel-turn-state";
import { WAITING_DELAY_MS } from "./components/player-hud/WaitingBanner";
import { useDetailThinking } from "./detail-thinking";
import { reportsZoneViewing } from "./components/player-hud/zone-viewing";

/**
 * "Thinking…" on our own plate while the engine waits on us (item 58), and "Opponent is
 * deciding…" on theirs in a duel against a person. Same pill as "Bot is thinking…" (StatusPill).
 * Hidden information: only "a decision is pending", which the game pausing already shows; never
 * what the decision is.
 *
 * The boundary (localDecisionOpen): a REAL engine question shown to us in the options panel:
 *   - an effect's prompt (pending "prompt": which card / zone / option / position, yes or no,
 *     an attack's target…), until it is answered;
 *   - a chain window the panel puts up as the chain dialog (chainDialogFor: a link on the chain,
 *     a forced window, the engine saying our cards answer the event, or an open window on the
 *     bot's turn, which pauses the bot), WITH OR WITHOUT a card to chain: a bluff-mode window with
 *     only Don't respond is a decision like any other (item 60: the pill must not tell real
 *     windows from bluffs).
 * Not a decision: our own turn's idle menu (pending "idle") or Battle Phase menu ("battle"),
 * an open game state on our own turn ("Activate now?", it stays in the panel and never
 * interrupts us), the bot's turn, anything while a choice is in
 * flight or a result is held for the board to play out.
 *
 * Auto-skips never flash it: windows the chain stops skip are passed on the server and never
 * reach us; and the pill shows only once the
 * question has stayed up DECIDING_DELAY_MS (a window replaced or passed by itself before that
 * never shows it). It goes the moment the answer is sent or the question closes.
 */
export const DECIDING_DELAY_MS = 500;
export const LOCAL_DECIDING_TEXT = "Thinking…";
export const OPPONENT_DECIDING_TEXT = "Opponent is thinking…";
/** What a screen reader hears; the pill hangs on their own plate, so it is shorter there and leaves their name more room. */
export const OPPONENT_NAMING_TEXT = "Opponent is choosing a card name…";
export const OPPONENT_NAMING_PILL_TEXT = "Choosing a card…";

export interface LocalDecisionInputs {
  /** The options panel runs (Assisted Mode, a seated player). */
  enabled: boolean;
  gameActive: boolean;
  /** The panel's result is live (available, not a bot duel's stale own-turn options). */
  isActive: boolean;
  /** A choice in flight, or the next result held for the board's animations. */
  busy: boolean;
  pending: string | null | undefined;
  /** The engine's prompt is on screen (not the one just answered). */
  promptShown: boolean;
  respond?: { chainLength?: number; forced?: boolean; responding?: boolean };
  /** Cards the chain window lists to chain (the panel's rows, Don't respond / Pass not counted). */
  chainRows: number;
  botDuel: boolean;
  isLocalTurn: boolean;
}

export function localDecisionOpen(i: LocalDecisionInputs): boolean {
  if (!i.enabled || !i.gameActive || !i.isActive || i.busy) return false;
  if (i.pending === "prompt") return i.promptShown;
  // Any chain window on screen counts, with or without a card to chain: in bluff mode a window
  // with nothing to chain is shown on purpose, and it must look and behave like a real one
  // (item 60). Windows the chain stops skip never reach us, so they never show it.
  if (i.pending !== "chain") return false;
  return chainDialogFor({ available: true, pending: "chain", respond: i.respond }, { botDuel: i.botDuel, isLocalTurn: i.isLocalTurn }).dialog;
}

/** The event the options panel sends whenever localDecisionOpen changes. */
export const LOCAL_DECISION_EVENT = "local-decision";

/**
 * What the OTHER duelist may be told (duel:deciding, item 58b, option C). Between two people only the
 * card-name question is told now (cardNameSignOnly, DecidingReporter); the rest of this is the rule
 * for all other questions, should they ever be told there. It is open for: an effect's prompt on
 * screen, or ANY chain window that reached us (real, bluff with only Don't respond, open windows),
 * either turn. Which windows reach us is the player's chain stops choice (the engine decides:
 * socket assistedPvp.e2e "whether Bob gets the chain window"): Off = none, so no signal; Bluff =
 * every window, so nothing told apart; Auto = only with a card to chain, the tell the chain stops
 * selector discloses (AUTO_TELL_TEXT). Not localDecisionOpen itself: for an open window (no chain
 * yet) that one reads respond.responding, which depends on our cards and would tell a bluff
 * window from a real one.
 */
export function relayDecisionOpen(i: Pick<LocalDecisionInputs, "enabled" | "gameActive" | "isActive" | "busy" | "pending" | "promptShown">): boolean {
  if (!i.enabled || !i.gameActive || !i.isActive || i.busy) return false;
  if (i.pending === "prompt") return i.promptShown;
  return i.pending === "chain";
}

/** The event the options panel sends whenever relayDecisionOpen changes (DecidingReporter relays it). */
export const RELAY_DECISION_EVENT = "relay-decision";

type DecidingEvents = {
  on: (event: typeof LOCAL_DECISION_EVENT, listener: (payload: { open: boolean }) => void) => void;
  off: (event: typeof LOCAL_DECISION_EVENT, listener: (payload: { open: boolean }) => void) => void;
};

/** `cardName`: the question is a card name to declare (see cardNameSignOnly). */
type RelayDecision = { open: boolean; cardName?: boolean };
type RelayEvents = {
  on: (event: typeof RELAY_DECISION_EVENT, listener: (payload: RelayDecision) => void) => void;
  off: (event: typeof RELAY_DECISION_EVENT, listener: (payload: RelayDecision) => void) => void;
};

/**
 * Follows the panel's local-decision events: shown DECIDING_DELAY_MS after a decision opens (if
 * it is still open), hidden at once when it closes. No live-region text: the question itself
 * is what a screen reader reads; saying "Deciding" to the one deciding is noise.
 */
export function watchLocalDeciding(events: DecidingEvents, onChange: (shown: boolean) => void, delayMs = DECIDING_DELAY_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let shown = false;
  const set = (next: boolean) => { if (next !== shown) { shown = next; onChange(next); } };
  const onDecision = (payload: { open: boolean }) => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!payload?.open) { set(false); return; }
    if (shown) return;
    timer = setTimeout(() => { timer = null; set(true); }, delayMs);
  };
  events.on(LOCAL_DECISION_EVENT, onDecision);
  return () => {
    events.off(LOCAL_DECISION_EVENT, onDecision);
    if (timer) clearTimeout(timer);
  };
}

/** Our plate's "Thinking…" pill state (watchLocalDeciding). Nothing for a spectator / replay. */
export function useLocalDeciding(duel: Pick<YGODuel, "client" | "config" | "isGameActive"> & { events: DecidingEvents }): BotThinkingState {
  const [shown, setShown] = useState(false);
  const seated = isSeatedPlayer(duel);
  useEffect(() => (seated ? watchLocalDeciding(duel.events, setShown) : undefined), [duel, seated]);
  // Reading an activation's card detail (item 59's thinking pause): "Thinking…" at once.
  const reading = useDetailThinking(duel.events as never);
  return { shown: (shown || reading) && seated && !!duel.isGameActive, announcement: "" };
}

/**
 * A duel against a person: the opponent holds priority in OUR turn, i.e. we passed it to them and
 * they choose whether to respond (the signal the board's "Waiting for the opponent…" already
 * uses). Not in a bot duel (the bot keeps "Bot is thinking…"), solo, or a test that controls
 * both sides. The fallback for an opponent whose client sends no duel:deciding (item 58b, below):
 * once one arrives in this duel, that signal alone decides.
 */
export function opponentDecidingShown(s: {
  isPlayerClient: boolean;
  gameActive: boolean;
  turn: number;
  isLocalTurn: boolean;
  hasPriority: boolean;
  options: unknown;
}): boolean {
  const o = (s.options ?? {}) as { botDuel?: unknown; solo?: unknown; controlOpponentCards?: unknown; puzzle?: unknown };
  if (o.botDuel || o.solo || o.controlOpponentCards || o.puzzle) return false;
  return s.isPlayerClient && s.gameActive && s.turn >= 1 && s.isLocalTurn && !s.hasPriority;
}

/**
 * Item 58b: the opponent's own engine questions (inside an effect, on their turn too), told to us
 * through ygo-socket-server's duel:deciding (transport/handlers/deciding.handler.ts). The sender's
 * options panel dispatches relay-decision (relayDecisionOpen: prompts and every chain window that
 * reached us); DecidingSender turns those into { deciding } events.
 * Only that boolean goes over the wire, never the question. Not a duel command: never recorded,
 * replays never show it. Duels between two people only (reportsZoneViewing: no bot, solo, puzzle
 * or replay); the server drops it for spectators and bot rooms too.
 */
export const DECIDING_RELAY_EVENT = "duel:deciding";
/** While a question stays open its state is sent again this often (a tab that closes mid-question
 * leaves the other side's pill up no longer than DECIDING_STALE_MS). */
export const DECIDING_KEEPALIVE_MS = 30_000;
/** The receiver drops an "open" it has heard nothing about for this long. */
export const DECIDING_STALE_MS = 75_000;

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
};
const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Coalesces the relay-decision events into the duel:deciding events sent: an open is sent only
 * once it has held DECIDING_DELAY_MS (the same rule as our own pill, so a window auto-passed or
 * replaced never reaches the other side), a close is sent at once for an open that was sent (and
 * cancels one that wasn't), an unchanged state is not sent twice, and an open is re-sent every
 * DECIDING_KEEPALIVE_MS.
 */
export class DecidingSender {
  private sent = false;
  private openTimer: unknown = null;
  private keepAliveTimer: unknown = null;

  constructor(
    private send: (deciding: boolean) => void,
    private timers: Timers = realTimers,
    private delayMs = DECIDING_DELAY_MS,
  ) {}

  update(open: boolean): void {
    if (open) {
      if (this.sent || this.openTimer !== null) return;
      this.openTimer = this.timers.setTimeout(() => {
        this.openTimer = null;
        this.sent = true;
        this.send(true);
        this.armKeepAlive();
      }, this.delayMs);
      return;
    }
    if (this.openTimer !== null) this.timers.clearTimeout(this.openTimer);
    this.openTimer = null;
    if (!this.sent) return;
    this.sent = false;
    if (this.keepAliveTimer !== null) this.timers.clearTimeout(this.keepAliveTimer);
    this.keepAliveTimer = null;
    this.send(false);
  }

  /** The duel UI unmounts: closes what was sent open, at once. */
  dispose(): void {
    this.update(false);
  }

  private armKeepAlive(): void {
    if (this.keepAliveTimer !== null) this.timers.clearTimeout(this.keepAliveTimer);
    this.keepAliveTimer = this.timers.setTimeout(() => {
      this.keepAliveTimer = null;
      if (!this.sent) return;
      this.send(true);
      this.armKeepAlive();
    }, DECIDING_KEEPALIVE_MS);
  }
}

/**
 * The duel's options as the rules here read them. Whether this client plays both sides is told by the
 * fields: the server's rooms say controlOpponentCards for two people too.
 */
export function signOptions(duel: { ygo?: { options?: unknown } } & Parameters<typeof playsBothSides>[0]): object {
  return { ...(duel?.ygo?.options as object | undefined), controlOpponentCards: playsBothSides(duel) };
}

/**
 * Two people in a server's room: the one sign between them is "Choosing a card…". The general
 * "Opponent is thinking…" is neither sent nor shown there, on purpose. It would also come up while the
 * opponent holds an answer they may leave out, and so tell that they have something to answer with.
 * That a card name is being declared tells nothing: the card that asks for it is open on the field.
 */
export function cardNameSignOnly(duel: Parameters<typeof signOptions>[0]): boolean {
  return !!(duel.ygo?.options as { controlOpponentCards?: unknown } | undefined)?.controlOpponentCards && !playsBothSides(duel);
}

type ReporterDuel = Pick<YGODuel, "client" | "config"> & {
  fields?: YGODuel["fields"];
  events: RelayEvents;
  ygo?: { options?: unknown };
  serverActions?: { room?: { id?: () => string | null; send?: (event: string, data?: Record<string, unknown>) => boolean } };
};

/** Tells the other duelist while an engine question waits on us (DecidingSender). Renders nothing. */
export function DecidingReporter({ duel }: { duel: ReporterDuel }): null {
  const enabled = reportsZoneViewing({
    isPlayerClient: isSeatedPlayer(duel),
    roomId: duel.serverActions?.room?.id?.() ?? null,
    options: signOptions(duel),
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const sender = new DecidingSender((deciding) => { duel.serverActions?.room?.send?.(DECIDING_RELAY_EVENT, { deciding }); });
    const onDecision = (payload: RelayDecision) => sender.update(!!payload?.open && (!!payload.cardName || !cardNameSignOnly(duel)));
    duel.events.on(RELAY_DECISION_EVENT, onDecision);
    return () => {
      duel.events.off(RELAY_DECISION_EVENT, onDecision);
      sender.dispose();
    };
  }, [duel, enabled]);
  return null;
}

/** A duel:deciding event as the receiver gets it: the boolean, or null when it isn't one. */
export function readDeciding(data: unknown): boolean | null {
  if (!data || typeof data !== "object") return null;
  const deciding = (data as Record<string, unknown>).deciding;
  return typeof deciding === "boolean" ? deciding : null;
}

/** The one thing an open duel:deciding may say about the question: a card name is being declared (public anyway). */
const isAboutCardName = (data: unknown): boolean => (data as { about?: unknown } | null)?.about === "cardName";

/** The duel event duel:deciding is dispatched as (core/room-events.ts). */
export const OPPONENT_DECIDING_EVENT = "opponent-deciding";

type OpponentDecidingEvents = {
  on: (event: typeof OPPONENT_DECIDING_EVENT, listener: (data: unknown) => void) => void;
  off: (event: typeof OPPONENT_DECIDING_EVENT, listener: (data: unknown) => void) => void;
};

/**
 * Follows the opponent's duel:deciding events and calls `onChange` with whether they are deciding
 * (false once closed, or when an open was not heard about for DECIDING_STALE_MS). Returns the stop
 * function.
 */
export function watchOpponentDeciding(events: OpponentDecidingEvents, onChange: (deciding: boolean, cardName: boolean) => void): () => void {
  let staleTimer: ReturnType<typeof setTimeout> | null = null;
  const clearStale = () => {
    if (staleTimer) clearTimeout(staleTimer);
    staleTimer = null;
  };
  const onDeciding = (data: unknown) => {
    const deciding = readDeciding(data);
    if (deciding === null) return;
    clearStale();
    onChange(deciding, deciding && isAboutCardName(data));
    if (deciding) staleTimer = setTimeout(() => { staleTimer = null; onChange(false, false); }, DECIDING_STALE_MS);
  };
  events.on(OPPONENT_DECIDING_EVENT, onDeciding);
  return () => {
    events.off(OPPONENT_DECIDING_EVENT, onDeciding);
    clearStale();
  };
}

type OpponentDecidingInputs = Parameters<typeof opponentDecidingShown>[0];

/**
 * What the opponent's plate shows. `signal` is the last duel:deciding heard in this duel (null:
 * none yet, i.e. an older client or no question so far): with one, it alone decides, shown at once
 * (the sender already held it DECIDING_DELAY_MS); without, the priority rule
 * (opponentDecidingShown) after WAITING_DELAY_MS.
 */
export function opponentDecidingMode(signal: boolean | null, s: OpponentDecidingInputs): { deciding: boolean; immediate: boolean } {
  if (signal === null) return { deciding: opponentDecidingShown(s), immediate: false };
  const o = (s.options ?? {}) as { botDuel?: unknown; solo?: unknown; controlOpponentCards?: unknown; puzzle?: unknown };
  if (o.botDuel || o.solo || o.controlOpponentCards || o.puzzle) return { deciding: false, immediate: true };
  return { deciding: signal && s.isPlayerClient && s.gameActive, immediate: true };
}

/** The last duel:deciding heard in this duel (watchOpponentDeciding), null until one arrives. */
function useDecidingHeard(duel: { events?: Partial<OpponentDecidingEvents> }): { deciding: boolean; cardName: boolean } | null {
  const [signal, setSignal] = useState<{ deciding: boolean; cardName: boolean } | null>(null);
  useEffect(() => {
    const events = duel.events;
    if (!events?.on || !events?.off) return undefined;
    return watchOpponentDeciding(events as OpponentDecidingEvents, (deciding, cardName) => setSignal({ deciding, cardName }));
  }, [duel]);
  return signal;
}

export function useOpponentDecidingSignal(duel: { events?: Partial<OpponentDecidingEvents> }): boolean | null {
  return useDecidingHeard(duel)?.deciding ?? null;
}

/**
 * The opponent's "Opponent is thinking…" pill: from their duel:deciding signal when their client
 * sends it, else from the priority rule after the same delay as the waiting banner.
 */
export function useOpponentDeciding(
  duel: Pick<YGODuel, "isGameActive"> & { fields?: YGODuel["fields"]; ygo: { options?: unknown }; events?: Partial<OpponentDecidingEvents> },
  turnState: DuelTurnState,
): BotThinkingState {
  const signal = useDecidingHeard(duel);
  const heard = cardNameSignOnly(duel) ? !!signal?.cardName : signal?.deciding ?? null;
  const { deciding, immediate } = opponentDecidingMode(heard, {
    isPlayerClient: turnState.isPlayerClient,
    gameActive: !!duel.isGameActive,
    turn: turnState.turn,
    isLocalTurn: turnState.isLocalTurn,
    hasPriority: turnState.hasPriority,
    options: signOptions(duel),
  });
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!deciding || immediate) { setDelayed(false); return; }
    const timer = setTimeout(() => setDelayed(true), WAITING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [deciding, immediate]);
  const shown = deciding && (immediate || delayed);
  return { shown, announcement: !shown ? "" : signal?.cardName ? OPPONENT_NAMING_TEXT : OPPONENT_DECIDING_TEXT };
}
