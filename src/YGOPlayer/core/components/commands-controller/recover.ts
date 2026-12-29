import type { YGODuel } from "../../YGODuel";

/** What a timeline move needs from the duel (YGODuel satisfies it). */
export type RecoverDuel = Pick<YGODuel, "commands"> & {
  logger?: { error(scope: string, message: string, ...data: unknown[]): void };
  /** The board couldn't follow a timeline move: resync it from the server (YGODuel.onBoardDesync). */
  onBoardDesync?(error: unknown): void;
};

/**
 * Jumps to a command for a timeline move whose turn has come in the queue. What still waits came after
 * that move, so it keeps waiting: inRecover alone would apply it first, and the jump would then lose it.
 */
export function jumpInRecover(duel: YGODuel, commandId: number): boolean {
  const later = duel.commands.takeWaiting();
  const ok = inRecover(duel, () => duel.ygo.goToCommand(commandId));
  duel.commands.putBackWaiting(later);
  return ok;
}

/**
 * Runs a timeline move (undo / redo / goto / play) inside a recover, and always ends the recover.
 * A move that throws (a hidden-information board: undoing a command of a card this client never
 * saw, "card not found in S2-1") used to leave the controller recovering for good: every later
 * command queued and the board stopped following the server (item 25d). Now the error is logged,
 * the recover ends, and the duel resyncs its board from the server. Returns whether it went through.
 */
export function inRecover(duel: RecoverDuel, move: () => void): boolean {
  let ok = true;
  try {
    duel.commands.startRecover();
    move();
  } catch (error) {
    ok = false;
    duel.logger?.error("YGOCommandsController", "timeline move failed, resyncing the board", error);
  } finally {
    duel.commands.endRecover();
  }
  if (!ok) {
    duel.onBoardDesync?.(new Error("timeline move failed"));
    // Anything queued meanwhile plays on instead of waiting behind a recover that is over.
    const commands = duel.commands as { processNextCommand?: () => void };
    if (typeof commands.processNextCommand === "function") setTimeout(() => commands.processNextCommand?.());
  }
  return ok;
}
