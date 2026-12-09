/**
 * Whether the duelist may move the duel's timeline (undo / redo / play /
 * goto). With hidden information between two people the server refuses
 * it (ygo-core item 86e: either player could rewind the other's draws and
 * plays); a bot duel, a solo duel or a room that allows it keeps it.
 */
export function timelineAllowed(options: Record<string, unknown> | undefined): boolean {
  const o = options ?? {};
  const hidden = !!o.hiddenInfoClient || !!o.hiddenInfo;
  if (!hidden) return true;
  return !!o.botDuel || !!o.solo || !!o.allowClientUndo;
}
