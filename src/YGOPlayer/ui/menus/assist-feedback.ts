/** A choice still waiting for the server after a while (a long bot think holds the engine). */
export const ASSIST_SLOW_TEXT = "Still waiting for the server… the bot may still be thinking.";

/** "Working on your move…" while a choice waits for the server's answer. */
export const ASSIST_WORKING_TEXT = "Working on your move…";

/**
 * What the panel says about the move in flight and the last refusal. The refusal shows even with
 * the panel collapsed (the Master Duel style folds it): an attack refused from a card or its sword
 * must never go unseen. "Working on your move…" shows for a move made from the board (its card
 * menu, the attack sword), which has no row spinner, and for any move while the panel is folded.
 */
export function assistFeedback({ pendingKey, error, collapsed }: { pendingKey: string | null; error: string | null; collapsed: boolean }): { working: string | null; error: string | null } {
  const fromBoard = pendingKey === "menu" || !!pendingKey?.startsWith("card:");
  return { working: pendingKey !== null && (fromBoard || collapsed) ? ASSIST_WORKING_TEXT : null, error };
}
