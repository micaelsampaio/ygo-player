import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";

/** The moves that failed on this page, for each copy of the duel: a board built again starts without any. */
const failedMoves = new WeakMap<YGODuel["ygo"], Set<number>>();

/** The core threw on a move of the server, or refused it, and the board is not where the move leads. */
export function moveFailed({ ygo }: YGODuel, commandId: number): void {
  const failed = failedMoves.get(ygo) ?? new Set();
  failedMoves.set(ygo, failed.add(commandId));
}

/**
 * A timeline step names the move it starts from or goes to. One that failed here is not in this page's
 * list, and ygo-core would take its id for the start of the duel. Only those count: any other id the page
 * does not have (-1, the start; a pass that was already so) goes to ygo-core as it is.
 */
export function lacksMove({ ygo }: YGODuel, commandId: number): boolean {
  return !!failedMoves.get(ygo)?.has(commandId) && ygo.commands.indexOfById(commandId) === -1;
}

/**
 * For a step whose turn has come: true when its move failed here. The board then stays where it is
 * and is asked for again. While catching up it is a move that failed, like any other.
 */
export function stopsForMissingMove(duel: YGODuel, commandId: number): boolean {
  if (!lacksMove(duel, commandId)) return false;
  if (duel.commands.isRecovering()) throw new Error(`the duel has no move ${commandId}`);
  duel.commands.setState(YGOCommandsControllerState.IDLE);
  duel.serverActions.askForMove(commandId);
  return true;
}
