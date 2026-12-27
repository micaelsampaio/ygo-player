import { useEffect, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import "./style.css";

/** Moves waiting, at normal speed, before the button shows: 3 to 10 seconds of animations. Up to 5 wait in normal play. */
export const SKIP_SHOW_MOVES = 8;
const CHECK_MS = 250;

type SkipDuel = Pick<YGODuel, "skipToNow"> & {
  commands: Pick<YGODuel["commands"], "waiting">;
  core: Pick<YGODuel["core"], "timeScale">;
  config: Pick<YGODuel["config"], "gameMode" | "options">;
};

/** Once up it stays until the last moves play, so a number that goes up and down does not make it blink. */
export function skipShown(shown: boolean, waiting: number, speed: number): boolean {
  return shown ? waiting > 1 : waiting / (speed || 1) >= SKIP_SHOW_MOVES;
}

/** A replay has its timeline, and a duel on one screen has nobody to fall behind. */
export function canSkip(duel: Pick<SkipDuel, "config">): boolean {
  return duel.config.gameMode !== "REPLAY" && !duel.config.options?.zeroLpPrompt;
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
/** A mouse click does not take the focus: Space stays the panel's. */
const keepFocusOff = (e: { preventDefault(): void; stopPropagation(): void }) => { e.preventDefault(); e.stopPropagation(); };

/** The board is many moves behind (the tab was hidden, the connection came back): one click shows it as it is now. */
export function SkipToNow({ duel }: { duel: SkipDuel }) {
  const [shown, setShown] = useState(false);
  const enabled = canSkip(duel);
  useEffect(() => {
    if (!enabled) return;
    const check = () => setShown((prev) => skipShown(prev, duel.commands.waiting, duel.core.timeScale));
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => { clearInterval(timer); setShown(false); };
  }, [duel, enabled]);

  return <>
    <div className="ygo-visually-hidden" role="status" aria-live="polite">
      {shown && "The board is several moves behind. Use the Skip to now button to catch up."}
    </div>
    {shown && <button
      type="button"
      className="ygo-skip-to-now"
      title="Show the board as it is now"
      onMouseDown={keepFocusOff}
      onMouseUp={stop}
      onMouseMove={stop}
      onPointerDown={stop}
      onKeyDown={stop}
      onClick={(e) => { stop(e); setShown(false); duel.skipToNow(); }}
    >
      Skip to now
    </button>}
  </>;
}
