import { useEffect, useReducer, useRef } from "react";

/**
 * The bot duel chain window's countdown for players new to bot duels: after `seconds` with no
 * touch it answers "Don't respond" (the same Pass the button sends). Any interaction with the
 * dialog or the board stops it for this window; a new window starts it again.
 */
export interface CountdownState {
  remaining: number;
  /** Stopped by an interaction: it never fires for this window. */
  stopped: boolean;
  fired: boolean;
}

export type CountdownEvent =
  | { type: "tick"; paused: boolean }
  | { type: "interact" }
  | { type: "reset"; seconds: number };

export function startCountdown(seconds: number): CountdownState {
  return { remaining: Math.max(0, Math.floor(seconds)), stopped: false, fired: false };
}

/** One step. A tick while paused (a move in flight) keeps the count; at 0 it fires once. */
export function countdownStep(state: CountdownState, event: CountdownEvent): CountdownState {
  switch (event.type) {
    case "reset":
      return startCountdown(event.seconds);
    case "interact":
      return state.stopped || state.fired ? state : { ...state, stopped: true };
    case "tick": {
      if (state.stopped || state.fired || event.paused) return state;
      const remaining = Math.max(0, state.remaining - 1);
      return { ...state, remaining, fired: remaining === 0 };
    }
  }
}

/** The visible line while it runs. */
export function countdownText(remaining: number): string {
  return `Letting it continue in ${remaining} s. Tap anything to take your time.`;
}

/** What a screen reader hears, once when it starts and once when it stops. */
export function countdownAnnouncement(state: CountdownState, seconds: number): string {
  if (state.stopped) return "Countdown stopped. Take your time.";
  return `If you do nothing, Don't respond is picked in ${seconds} seconds.`;
}

/** Interactions that stop it, anywhere on the page (the dialog or the board). */
const INTERACTIONS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/**
 * Runs the countdown while `seconds` is set (null: off). `resetKey` changing (a new window)
 * starts it again; `paused` (a move in flight) holds it. Calls `onDone` once at 0.
 */
export function useAutoPassCountdown({ seconds, resetKey, paused, onDone }: {
  seconds: number | null | undefined;
  resetKey: string;
  paused: boolean;
  onDone: () => void;
}): CountdownState | null {
  const on = !!seconds && seconds > 0;
  const [state, dispatch] = useReducer(countdownStep, startCountdown(seconds ?? 0));
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => { if (on) dispatch({ type: "reset", seconds: seconds as number }); }, [on, seconds, resetKey]);

  const running = on && !state.stopped && !state.fired;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => dispatch({ type: "tick", paused: pausedRef.current }), 1000);
    const stop = () => dispatch({ type: "interact" });
    for (const type of INTERACTIONS) document.addEventListener(type, stop, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      for (const type of INTERACTIONS) document.removeEventListener(type, stop, { capture: true });
    };
  }, [running]);

  useEffect(() => { if (on && state.fired) doneRef.current(); }, [on, state.fired]);

  return on ? state : null;
}
