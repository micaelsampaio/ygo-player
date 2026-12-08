/**
 * The "thinking pause" (item 59 part 2, client only): while the card detail opened from the
 * activation banner or a duel log activation row is up, the local player is reading, so what the
 * client would answer for them waits:
 *   - the bot duel chain window's auto-pass countdown (prompt-dialog/auto-pass-countdown.ts) is
 *     paused, and resumes from where it was when the dialog closes; opening and closing the
 *     dialog don't count as the touch that stops it for good;
 *   - a held OK / "Pass automatically" in a manual duel (YGODuel's priority auto-pass) doesn't
 *     pass while it's open; on close it passes if it still holds priority;
 * and our plate shows the "Thinking…" pill (local-deciding.ts). Nothing on the server waits:
 * the bot, the opponent, the bot-turn pause timeout, disconnect / guest grace, solo idle and
 * chain stops run as before.
 */
import { useEffect, useState } from "react";

export const DETAIL_THINKING_EVENT = "card-detail-thinking";

/** Marks the elements that open the detail (and the dialog): touching them isn't "an interaction" that stops the countdown. */
export const THINKING_PAUSE_ATTR = "data-thinking-pause";

type ThinkingEvents = {
  on: (event: typeof DETAIL_THINKING_EVENT, listener: (payload: { open: boolean }) => void) => void;
  off: (event: typeof DETAIL_THINKING_EVENT, listener: (payload: { open: boolean }) => void) => void;
};

/** Whether an event's target is inside an opener / the detail (`THINKING_PAUSE_ATTR`). */
export function isThinkingPauseTarget(target: EventTarget | null): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null;
  return !!el?.closest?.(`[${THINKING_PAUSE_ATTR}]`);
}

/**
 * Whether a touch leaves the chain window's countdown running (paused, not stopped): any touch
 * while the detail is open (reading it, closing it with a click, Escape or the backdrop), and the
 * one on the banner / log row that opens it. Every other touch stops it for the window, as before.
 */
export function countdownInteractionIgnored(thinking: boolean, target: EventTarget | null): boolean {
  return thinking || isThinkingPauseTarget(target);
}

/** Whether the detail is open now, following the dialog's events. */
export function useDetailThinking(events: ThinkingEvents | undefined): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!events?.on) return;
    const on = (payload: { open: boolean }) => setOpen(!!payload?.open);
    events.on(DETAIL_THINKING_EVENT, on);
    return () => events.off(DETAIL_THINKING_EVENT, on);
  }, [events]);
  return open;
}
