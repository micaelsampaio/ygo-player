import { useLayoutEffect, useRef, useState } from "react";
import { PressMemory } from "./press-memory";

/** A tap this soon after a question came up was not an answer to it: nobody reads and answers that fast. */
export const UNREAD_MS = 350;
/** A page in the background draws no frames: its question counts as drawn after this long. */
const NOT_DRAWN_MS = 1000;

/**
 * Whether the tap being handled now came before the player could have read the question on screen:
 * the second tap of a double tap on the one before, or a tap meant for the board. Such a tap answers
 * nothing. Counted from the frame that showed the question to the tap itself, not to when the page
 * got round to it: a slow phone does both late. The same for a press that began before that frame (a
 * held key too), and for the second press of a slow double click that answered the question before
 * (press-memory.ts): the player hears of that one (`onSecond`), who may have meant it. `answered` tells
 * that the tap being handled now answers, `refused` that its answer did not count.
 */
export function useUnread(question: unknown, onScreen: boolean, onSecond: (at: { x: number; y: number }) => void): { unread: () => boolean; answered: () => void; refused: () => void } {
  const [presses] = useState(() => new PressMemory());
  useLayoutEffect(() => presses.listen(window), [presses]);
  const drawnAt = useRef(-Infinity);
  useLayoutEffect(() => {
    drawnAt.current = onScreen ? Infinity : -Infinity;
    if (!onScreen) return;
    const drawn = () => { drawnAt.current = Math.min(drawnAt.current, performance.now()); };
    // The next frame draws it; the one after says it was drawn.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(drawn); });
    const timer = setTimeout(drawn, NOT_DRAWN_MS);
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [question, onScreen]);
  return {
    unread: () => {
      if ((window.event?.timeStamp ?? performance.now()) - drawnAt.current < UNREAD_MS || presses.beganBefore(window.event, drawnAt.current)) return true;
      const second = presses.second(window.event);
      if (!second) return false;
      onSecond(second);
      return true;
    },
    answered: () => presses.answered(window.event),
    refused: () => presses.refused(),
  };
}
