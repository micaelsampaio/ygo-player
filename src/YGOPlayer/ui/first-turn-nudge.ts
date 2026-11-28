import { getStorage, safeGetItem, safeSetItem } from "../scripts/safe-storage";

/**
 * When the "Your turn" hint banner (ui/turn-hint.ts, ui/menus/turn-hint-banner.tsx) retires, in
 * this browser: on ✕ ("dismissed"), after a finished duel ("done") or after it was shown on
 * FIRST_TURN_NUDGE_MAX_TURNS turns (the stored count). Storage can be missing or throw (private
 * mode), in which case it simply shows again next time, never an error.
 */
export const FIRST_TURN_NUDGE_KEY = "ygo-first-turn-nudge";
/** The hint retires after this many turns it was shown on, over all duels. */
export const FIRST_TURN_NUDGE_MAX_TURNS = 6;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export interface FirstTurnNudgeState { dismissed: boolean; turns: number }

export function readFirstTurnNudge(storage: StorageLike | null | undefined = getStorage()): FirstTurnNudgeState {
  const raw = safeGetItem(FIRST_TURN_NUDGE_KEY, storage ?? undefined);
  if (raw === "dismissed" || raw === "done") return { dismissed: true, turns: FIRST_TURN_NUDGE_MAX_TURNS };
  const turns = Number(raw);
  return { dismissed: false, turns: Number.isInteger(turns) && turns > 0 ? turns : 0 };
}

export function shouldShowFirstTurnNudge(state: FirstTurnNudgeState): boolean {
  return !state.dismissed && state.turns < FIRST_TURN_NUDGE_MAX_TURNS;
}

/** ✕: never again in this browser (until the setting is switched on again). */
export function dismissFirstTurnNudge(storage: StorageLike | null | undefined = getStorage()): void {
  safeSetItem(FIRST_TURN_NUDGE_KEY, "dismissed", storage ?? undefined);
}

/** A finished duel: the hint has done its job. */
export function retireFirstTurnNudge(storage: StorageLike | null | undefined = getStorage()): void {
  safeSetItem(FIRST_TURN_NUDGE_KEY, "done", storage ?? undefined);
}

/** The settings switched "Your turn hints" on: it shows again, from 0 turns. */
export function resetFirstTurnNudge(storage: StorageLike | null | undefined = getStorage()): void {
  safeSetItem(FIRST_TURN_NUDGE_KEY, "0", storage ?? undefined);
}

/** Counts one more turn the hint was shown on; returns the new count. */
export function countFirstTurnNudgeTurn(storage: StorageLike | null | undefined = getStorage()): number {
  const state = readFirstTurnNudge(storage);
  if (state.dismissed) return state.turns;
  const turns = state.turns + 1;
  safeSetItem(FIRST_TURN_NUDGE_KEY, String(turns), storage ?? undefined);
  return turns;
}
