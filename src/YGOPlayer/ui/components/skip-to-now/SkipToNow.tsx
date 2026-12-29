import { useCallback, useEffect, useRef, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import "./style.css";

/**
 * Moves waiting, at normal speed, before the button shows: about 3 seconds of animations, the least
 * that is worth reading and pressing a button for. Up to 5 wait in normal play.
 */
export const SKIP_SHOW_MOVES = 8;
/**
 * One effect can queue more than that in front of a player who is watching (it sends 10 cards to
 * the Graveyard, one entry each), and it has played down in 2 or 3 seconds. Somebody who was not
 * away gets the button only when the board stays behind for this long.
 */
export const BEHIND_MS = 10_000;
/** How long after the tab shows again, or the connection is back, a backlog still counts as missed. */
const AWAY_MS = 5_000;
/** The pressed button stays in its place this long: a double tap must not reach the board under it. */
export const PRESSED_MS = 600;
const CHECK_MS = 250;

type SkipDuel = Pick<YGODuel, "skipToNow"> & {
  commands: Pick<YGODuel["commands"], "waiting">;
  serverActions: Pick<YGODuel["serverActions"], "resyncing">;
  core: Pick<YGODuel["core"], "timeScale">;
  config: Pick<YGODuel["config"], "gameMode" | "options">;
};

/** A replay has its timeline, and a duel on one screen has nobody to fall behind. */
function canSkip(duel: Pick<SkipDuel, "config">): boolean {
  return duel.config.gameMode !== "REPLAY" && !duel.config.options?.zeroLpPrompt;
}

/** Says, at each look, whether the board is far enough behind for the button to appear. */
function watchBacklog(duel: Pick<SkipDuel, "commands" | "serverActions" | "core">) {
  let away = false;
  let awayUntil = 0;
  let behindSince: number | null = null;
  return (): boolean => {
    const now = Date.now();
    const { waiting } = duel.commands;
    // Counted from the return itself: the timers of a page in the background can stand still.
    const wasAway = away;
    away = document.hidden || duel.serverActions.resyncing;
    if (away || wasAway) awayUntil = now + AWAY_MS;
    if (waiting / (duel.core.timeScale || 1) < SKIP_SHOW_MOVES) { behindSince = null; return false; }
    behindSince ??= now;
    return now < awayUntil || now - behindSince >= BEHIND_MS;
  };
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
/** A mouse click does not take the focus: Space stays the panel's. */
const keepFocusOff = (e: { preventDefault(): void; stopPropagation(): void }) => { e.preventDefault(); e.stopPropagation(); };

const STATUS = {
  idle: "",
  shown: "The board is several moves behind. Use the Skip to now button to catch up.",
  pressed: "Skipped to now.",
  done: "Skipped to now.",
};

/** The board is many moves behind (the tab was hidden, the connection came back): one click shows it as it is now. */
export function SkipToNow({ duel }: { duel: SkipDuel }) {
  const [state, setState] = useState<keyof typeof STATUS>("idle");
  const status = useRef<HTMLDivElement>(null);
  const enabled = canSkip(duel);
  useEffect(() => {
    if (!enabled) return;
    const behind = watchBacklog(duel);
    const check = () => {
      const show = behind();
      const { waiting } = duel.commands;
      setState((prev) => {
        if (prev === "pressed") return prev;
        // Once up it stays until the last moves play, so a number that goes up and down does not make it blink.
        if (prev === "shown") return waiting > 1 ? prev : "idle";
        return show ? "shown" : prev;
      });
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); setState("idle"); };
  }, [duel, enabled]);

  const pressed = state === "pressed";
  useEffect(() => {
    if (!pressed) return;
    const timer = setTimeout(() => setState("done"), PRESSED_MS);
    return () => clearTimeout(timer);
  }, [pressed]);

  /** Its cleanup runs just before the button goes: the focus stays in the duel instead of falling to the page. */
  const handOverFocus = useCallback((button: HTMLButtonElement) => () => {
    if (document.activeElement === button) status.current?.focus();
  }, []);

  return <>
    <div ref={status} tabIndex={-1} className="ygo-visually-hidden" role="status" aria-live="polite">{STATUS[state]}</div>
    {(state === "shown" || pressed) && <button
      ref={handOverFocus}
      type="button"
      className="ygo-skip-to-now"
      title="Show the board as it is now"
      aria-disabled={pressed}
      onMouseDown={keepFocusOff}
      onMouseUp={stop}
      onMouseMove={stop}
      onPointerDown={stop}
      onKeyDown={stop}
      onClick={(e) => { stop(e); if (pressed) return; setState("pressed"); duel.skipToNow(); }}
    >
      Skip to now
    </button>}
  </>;
}
