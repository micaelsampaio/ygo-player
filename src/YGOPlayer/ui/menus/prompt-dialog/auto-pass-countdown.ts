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
 * Where a window's countdown is kept across a remount of its dialog (owned by the panel): the same
 * window shown again carries on from where it was (item 27: a re-shown window started at 10 again,
 * so it blinked and never got to 0). A different `key` is a new window: a fresh count.
 */
export interface CountdownMemory {
  current: { key: string; seconds: number; state: CountdownState } | null;
}

/** The count a window starts from: the remembered one for the same window, else a fresh one. */
export function initialCountdown(seconds: number, resetKey: string, memory?: CountdownMemory | null): CountdownState {
  const kept = memory?.current;
  if (kept && kept.key === resetKey && kept.seconds === seconds) return kept.state;
  return startCountdown(seconds);
}

export type KeyedCountdown = { key: string; state: CountdownState };

/** countdownStep for one window: a reset moves it to `key`; a tick or touch meant for another window is dropped. */
export function keyedCountdownStep(prev: KeyedCountdown, action: { key: string; event: CountdownEvent }): KeyedCountdown {
  if (action.event.type === "reset") return { key: action.key, state: countdownStep(prev.state, action.event) };
  return action.key === prev.key ? { key: prev.key, state: countdownStep(prev.state, action.event) } : prev;
}

/**
 * Runs the countdown while `seconds` is set (null: off). `resetKey` changing (a new window)
 * starts it again; `paused` (a move in flight) holds it. Calls `onDone` once at 0.
 * With `memory`, a remount for the same `resetKey` resumes the count instead of restarting it.
 */
export function useAutoPassCountdown({ seconds, resetKey, paused, onDone, memory, ignoreInteraction }: {
  seconds: number | null | undefined;
  resetKey: string;
  paused: boolean;
  onDone: () => void;
  memory?: CountdownMemory | null;
  /** A touch that doesn't stop it (item 59: opening / reading / closing an activation's card detail, which pauses it instead). */
  ignoreInteraction?: (event: Event) => boolean;
}): CountdownState | null {
  const on = !!seconds && seconds > 0;
  const length = on ? (seconds as number) : 0;
  // The window (and length) a count belongs to: only a change of either restarts it.
  const key = `${length}|${resetKey}`;
  const [keyed, dispatch] = useReducer(
    keyedCountdownStep,
    undefined,
    () => ({ key, state: initialCountdown(length, resetKey, memory) }),
  );
  // A new window: its own count, from the same render on (the old window's never reaches an effect).
  if (keyed.key !== key) dispatch({ key, event: { type: "reset", seconds: length } });
  const state = keyed.key === key ? keyed.state : startCountdown(length);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const ignoreRef = useRef(ignoreInteraction);
  ignoreRef.current = ignoreInteraction;

  useEffect(() => {
    if (memory && on && keyed.key === key) memory.current = { key: resetKey, seconds: length, state: keyed.state };
  }, [memory, on, key, keyed, resetKey, length]);

  const running = on && !state.stopped && !state.fired;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => dispatch({ key, event: { type: "tick", paused: pausedRef.current } }), 1000);
    const stop = (event: Event) => {
      if (ignoreRef.current?.(event)) return;
      dispatch({ key, event: { type: "interact" } });
    };
    for (const type of INTERACTIONS) document.addEventListener(type, stop, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      for (const type of INTERACTIONS) document.removeEventListener(type, stop, { capture: true });
    };
  }, [running, key]);

  // Once per window: a remount of a window that already fired doesn't answer it again.
  const doneForRef = useRef<string | null>(state.fired ? key : null);
  useEffect(() => {
    if (!on || !state.fired || doneForRef.current === key) return;
    doneForRef.current = key;
    doneRef.current();
  }, [on, state.fired, key]);

  return on ? state : null;
}
