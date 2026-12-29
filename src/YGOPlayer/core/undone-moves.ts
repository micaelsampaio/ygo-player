import { YGOCommandScope } from "ygo-core";
import type { YGODuel } from "./YGODuel";

/**
 * Whether a redo is possible: an undone move is still ahead of the duel's position. Chat and notes
 * after the last move don't count (ygo-core's hasNextCommand counts them). A new move drops the
 * undone ones, so this ends with it, or with the last redo.
 */
export function hasUndoneMoves(duel: { ygo?: Pick<YGODuel["ygo"], "commands"> | null }): boolean {
  const commands = duel.ygo?.commands;
  if (!commands) return false;
  for (let i = commands.index + 1; i < commands.length; i++) {
    if (commands.at(i)?.scope === YGOCommandScope.GAME) return true;
  }
  return false;
}
