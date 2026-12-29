import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";

/** The moves that failed on this page, for each copy of the duel: a board built again starts without any. */
const failedMoves = new WeakMap<YGODuel["ygo"], Set<number>>();

/** The core threw on a move of the server, or refused it, and the board is not where the move leads. */
export function moveFailed({ ygo }: YGODuel, commandId: number): void {
  const failed = failedMoves.get(ygo) ?? new Set();
  failedMoves.set(ygo, failed.add(commandId));
}

/** The moves not in this page's list because the board was already where they lead, each with the
 * moves before it: ygo-core puts a pass at the end of the list, after undone moves too. */
const alreadyThere = new WeakMap<YGODuel["ygo"], Map<number, number[]>>();

/** The core refused a move of the server, and the board is where the move leads anyway. */
export function moveAlreadySo({ ygo }: YGODuel, commandId: number): void {
  const moves = alreadyThere.get(ygo) ?? new Map();
  alreadyThere.set(ygo, moves.set(commandId, ygo.commands.map((command) => command.commandId)));
}

/**
 * Where a step that names this move starts from here. One that was already so: the nearest move before it
 * that is still in the list (a new move cuts off the undone ones), or the start of the duel. The pass of a
 * chat "ok" comes before its chat line, the move before it in the duel.
 */
export function placeOf({ ygo }: YGODuel, commandId: number): number {
  const has = (id: number) => ygo.commands.indexOfById(id) !== -1;
  const before = has(commandId) ? undefined : alreadyThere.get(ygo)?.get(commandId);
  return before ? [...before, commandId - 1].filter(has).at(-1) ?? -1 : commandId;
}

/**
 * A timeline step names the move it starts from or goes to. One that failed here is not in this page's
 * list, and ygo-core would take its id for the start of the duel. Only those count: -1, the
 * start, goes to ygo-core as it is, and a move that was already so has its place (placeOf).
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
