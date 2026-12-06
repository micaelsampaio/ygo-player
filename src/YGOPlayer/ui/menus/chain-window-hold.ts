/**
 * What the Assisted Mode panel does with each answer of the engine (item 27, 2026-12-06).
 *
 * The panel re-asks the engine often while a decision is on screen: every 3 s in a bot's-turn
 * chain window, on each duel notice, after each animation. Each answer of the SAME decision used
 * to go through the same holds as a new one (the board still animating, the chain "ahead of the
 * board"), and a held answer hides the chain dialog. The chain window on the bot's turn then
 * blinked: up for 0-3 s, hidden for 3 s, back with a fresh 10 s countdown that never got to 0
 * (Ivo's live duel, 22:25 CET: "it keeps appearing and disappearing", the countdown at 8 s).
 *
 * The rule: an answer that is the decision already on screen replaces it at once, with no hold;
 * a decision stays on screen until it's answered (the panel forgets it the moment a choice is
 * sent), superseded by a different one, or gone.
 */
import { chainAheadOfBoard, type AssistQueryResult } from "../../domain/assist-query";
import { decisionKey } from "../../domain/coach";

export type AnswerAction =
  /** The decision on screen asked again: shown at once, nothing reset. */
  | "keep"
  /** A chain link the board hasn't shown yet: wait for the board (re-asked meanwhile). */
  | "wait-for-board"
  /** A new decision (or none): through the animation gate as before. */
  | "offer";

export function classifyAnswer({ options, shownKey, boardChainLength, aheadSince, now, maxAheadMs }: {
  options: AssistQueryResult | null | undefined;
  /** decisionKey of the decision on screen; null once it's been answered or there's none. */
  shownKey: string | null;
  boardChainLength: number;
  /** When the chain first got ahead of the board (0: it isn't). */
  aheadSince: number;
  now: number;
  maxAheadMs: number;
}): { action: AnswerAction; aheadSince: number } {
  const key = decisionKey(options);
  if (shownKey !== null && key === shownKey) return { action: "keep", aheadSince: 0 };
  if (chainAheadOfBoard(options, boardChainLength)) {
    const since = aheadSince || now;
    if (now - since < maxAheadMs) return { action: "wait-for-board", aheadSince: since };
  }
  return { action: "offer", aheadSince: 0 };
}
