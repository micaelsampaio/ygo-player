/**
 * Assisted Mode, during the OPPONENT's turn: the engine can wait on the
 * viewer inside it — their chain window (chain a set Trap, a Quick-Play, a
 * hand trap, or don't respond) or a choice the opponent's effect makes them
 * take. In a duel against the bot, its turn is paused until they answer
 * (ygo-socket-server bot/duel/botTurnPause.ts). The panel says so, and
 * stays open for it.
 */

export type AssistPending = "idle" | "battle" | "chain" | "prompt";

/** The line the assisted panel shows while the opponent waits on the
 * viewer during the opponent's own turn; null on the viewer's turn, when
 * there's nothing to answer, or once the window on screen is no longer the
 * engine's (`settled`: the viewer answered it, or a newer answer is waiting
 * for the bot's moves to play out): the bot has resumed by then. */
export function opponentWaitingText({ pending, isLocalTurn, botDuel, chainLength, respondingTo, settled = false }: {
  pending: AssistPending | null | undefined;
  isLocalTurn: boolean;
  botDuel: boolean;
  chainLength?: number;
  /** The name of the card on top of the chain (what a response answers), when known. */
  respondingTo?: string;
  settled?: boolean;
}): string | null {
  if (settled || isLocalTurn || (pending !== "chain" && pending !== "prompt")) return null;
  const who = botDuel ? "The bot's turn is paused" : "Your opponent is waiting";
  if (pending === "prompt") return `${who} until you make this choice.`;
  // A bot duel's dialog has one pass button, Don't respond, for an open window too.
  if (chainLength === 0) return `${who}: activate a card now, or choose ${passLabel(botDuel ? undefined : 0)}.`;
  if (chainLength) return `${who}: respond to ${chainTarget(chainLength, respondingTo)}, or choose ${passLabel(chainLength)}.`;
  return `${who}: chain a card, or choose ${passLabel(chainLength)}.`;
}

/** "Fairy Tail - Luna's effect (chain link 1)", or "chain link 1" without a name: the link is
 * the effect already on the chain, not the card the viewer would chain (see yourChainLinkText). */
function chainTarget(chainLength: number, respondingTo?: string): string {
  return respondingTo ? `${respondingTo}'s effect (chain link ${chainLength})` : `chain link ${chainLength}`;
}

/** The link a card chained now would be: "Your card would be chain link 2". */
export function yourChainLinkText(chainLength: number | undefined): string | null {
  return chainLength === undefined ? null : `Your card would be chain link ${chainLength + 1}`;
}

/**
 * The chain window's pass button. "Don't respond" only when there is
 * something to respond to (a chain link); an open window with no chain yet
 * (after a summon, at a phase change) just moves on: "Continue". An older
 * server that doesn't send the chain length keeps "Don't respond".
 */
export function passLabel(chainLength: number | undefined): string {
  return chainLength === 0 ? "Continue" : "Don't respond";
}

/**
 * The phase moment an open chain window belongs to, from the engine's hint timing (ocgcore
 * field.h TIMING_*): "End of Main Phase", "Start of Battle Phase"... The phase moments take
 * precedence over the events that share a window with them; null when it names none of them.
 */
const TIMING_MOMENTS: ReadonlyArray<[number, string]> = [
  [0x4, "End of Main Phase"],
  [0x8, "Start of Battle Phase"],
  [0x10, "End of Battle Phase"],
  [0x20, "End Phase"],
  [0x2, "Standby Phase"],
  [0x1, "Draw Phase"],
];
/** The phases a Draw / Standby Phase hint can be stale for, by the board's phase (ygoPhase). */
const BOARD_PHASE_MOMENTS: Record<string, string> = { "Draw": "Draw Phase", "Standby": "Standby Phase", "Main Phase 1": "Main Phase 1" };

/**
 * The moment's name. The engine's hint timing stays at its last value, so a Draw / Standby Phase
 * hint can outlive its phase (a Main Phase 1 window read "Draw Phase"): with the board's phase
 * known (the server shows the window's phase on the board), that phase names it instead.
 */
export function timingMoment(timing: number | undefined, boardPhase?: string): string | null {
  if (!timing) return null;
  const moment = TIMING_MOMENTS.find(([flag]) => (timing & flag) !== 0)?.[1] ?? null;
  if ((moment === "Draw Phase" || moment === "Standby Phase") && boardPhase && BOARD_PHASE_MOMENTS[boardPhase]) return BOARD_PHASE_MOMENTS[boardPhase];
  return moment;
}

/** The chain window's section title: what the viewer would be doing. An open window at a phase
 * moment names it ("End of Main Phase: activate a card?"), like Dueling Nexus's prompt. */
export function respondSectionTitle(chainLength: number | undefined, respondingTo?: string, timing?: number, event?: string | null, boardPhase?: string): string {
  if (chainLength === 0) {
    const moment = timingMoment(timing, boardPhase);
    if (moment) return `${moment}: activate a card?`;
    // Nothing on the chain yet, but something just happened (a summon, an attack): name it.
    return event ? `Respond to ${event}` : "Activate now";
  }
  if (chainLength) return `Respond to ${chainTarget(chainLength, respondingTo)}`;
  return "Respond";
}

/** The panel's header during the opponent's turn: "Respond" for a chain
 * window with a chain to respond to, "Your choice" for a prompt, otherwise
 * the usual title. */
export function assistPanelTitle({ pending, isLocalTurn, chainLength }: {
  pending: AssistPending | null | undefined;
  isLocalTurn: boolean;
  chainLength?: number;
}): string {
  if (pending === "prompt") return "Your choice";
  if (pending === "chain" && !isLocalTurn && chainLength !== 0) return "Respond";
  return "Your options";
}

/** Whether the panel must stay expanded: the engine is waiting on exactly
 * this answer (a held prompt always; a chain window on the opponent's turn,
 * where the duel can't move on without it). */
export function mustStayOpen({ pending, isLocalTurn }: { pending: AssistPending | null | undefined; isLocalTurn: boolean }): boolean {
  return pending === "prompt" || (pending === "chain" && !isLocalTurn);
}
