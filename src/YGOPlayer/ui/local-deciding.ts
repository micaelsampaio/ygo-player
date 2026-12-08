import { useEffect, useState } from "react";
import type { YGODuel } from "../core/YGODuel";
import { chainDialogFor } from "./menus/chain-dialog-rule";
import type { BotThinkingState } from "./bot-thinking";
import { isSeatedPlayer, type DuelTurnState } from "./use-duel-turn-state";
import { WAITING_DELAY_MS } from "./components/player-hud/WaitingBanner";
import { useDetailThinking } from "./detail-thinking";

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

type DecidingEvents = {
  on: (event: typeof LOCAL_DECISION_EVENT, listener: (payload: { open: boolean }) => void) => void;
  off: (event: typeof LOCAL_DECISION_EVENT, listener: (payload: { open: boolean }) => void) => void;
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
 * uses; nothing new is sent). Not in a bot duel (the bot keeps "Bot is thinking…"), solo, or a
 * test that controls both sides. Their own choices inside an effect or on their own turn carry
 * no signal to us yet (see the item 58 report: a socket relay would be needed).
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

/** The opponent's "Opponent is thinking…" pill, after the same delay as the waiting banner. */
export function useOpponentDeciding(duel: Pick<YGODuel, "isGameActive"> & { ygo: { options?: unknown } }, turnState: DuelTurnState): BotThinkingState {
  const deciding = opponentDecidingShown({
    isPlayerClient: turnState.isPlayerClient,
    gameActive: !!duel.isGameActive,
    turn: turnState.turn,
    isLocalTurn: turnState.isLocalTurn,
    hasPriority: turnState.hasPriority,
    options: duel.ygo?.options,
  });
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!deciding) { setShown(false); return; }
    const timer = setTimeout(() => setShown(true), WAITING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [deciding]);
  return { shown: shown && deciding, announcement: shown && deciding ? OPPONENT_DECIDING_TEXT : "" };
}
