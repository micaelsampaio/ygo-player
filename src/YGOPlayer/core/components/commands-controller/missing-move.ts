import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";

/**
 * A timeline step names the move it starts from or goes to. This page lacks that move when it failed
 * here: ygo-core would take the unknown id for the start of the duel. -1 is the start, and really means it.
 */
export function lacksMove(duel: YGODuel, commandId: number): boolean {
  return commandId !== -1 && duel.ygo.commands.indexOfById(commandId) === -1;
}

/**
 * For a step whose turn has come: true when this page lacks its move. The board then stays where it is
 * and is asked for again. While catching up it is a move that failed, like any other.
 */
export function stopsForMissingMove(duel: YGODuel, commandId: number): boolean {
  if (!lacksMove(duel, commandId)) return false;
  if (duel.commands.isRecovering()) throw new Error(`the duel has no move ${commandId}`);
  duel.commands.setState(YGOCommandsControllerState.IDLE);
  duel.serverActions.askForMove(commandId);
  return true;
}
