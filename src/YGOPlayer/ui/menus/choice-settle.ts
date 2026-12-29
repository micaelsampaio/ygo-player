/**
 * Right after a choice the board can be still for a moment although moves are on their way (the
 * bot's, paced on the server), so the options panel holds the engine's next answer for a while.
 *
 * The server sends the moves a choice caused before it answers what comes next. On the player's own
 * turn an answer with something to offer therefore means the engine waits for them: nothing is left
 * to wait for but the moves already queued on the board. On the opponent's turn it doesn't: a window
 * can close by itself and the opponent plays on, so the wait stays.
 */
import type { AssistQueryResult } from "../../domain/assist-query";

export function endsSettle(options: AssistQueryResult | null | undefined, isLocalTurn: boolean): boolean {
  return !!options?.available && isLocalTurn;
}
