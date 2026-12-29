import { useEffect } from "react";

export const PRESS_AGAIN = "This is a new question. Press again to answer it.";
const VISIBLE_MS = 2500;

/**
 * Next to the second press of a double click, which answered nothing: it may have been meant. It floats
 * and takes no press, so nothing moves under the pointer that presses again.
 */
export function PressAgain({ at, close }: { at: { x: number; y: number } | null; close: () => void }) {
  useEffect(() => {
    if (!at) return;
    const timer = setTimeout(close, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [at, close]);
  if (!at) return null;
  return <div role="status" style={{
    position: "fixed", left: `clamp(8px, ${at.x - 90}px, calc(100vw - 188px))`, top: Math.max(8, at.y - 74), width: 180, zIndex: 10000, pointerEvents: "none",
    fontSize: 12, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4, color: "#fff", background: "rgba(0, 0, 0, 0.88)",
  }}>{PRESS_AGAIN}</div>;
}
