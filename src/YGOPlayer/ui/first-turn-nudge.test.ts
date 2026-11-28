import { describe, expect, it } from "vitest";
import {
  FIRST_TURN_NUDGE_MAX_TURNS, countFirstTurnNudgeTurn, dismissFirstTurnNudge, readFirstTurnNudge,
  resetFirstTurnNudge, retireFirstTurnNudge, shouldShowFirstTurnNudge,
} from "./first-turn-nudge";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
describe("first turn nudge storage", () => {
  it("shows on a fresh browser", () => {
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(memory()))).toBe(true);
  });
  it("stays off once dismissed", () => {
    const s = memory();
    dismissFirstTurnNudge(s);
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(s))).toBe(false);
    expect(countFirstTurnNudgeTurn(s)).toBe(FIRST_TURN_NUDGE_MAX_TURNS);
  });
  it("retires on its own after a few turns", () => {
    const s = memory();
    for (let i = 0; i < FIRST_TURN_NUDGE_MAX_TURNS - 1; i++) countFirstTurnNudgeTurn(s);
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(s))).toBe(true);
    countFirstTurnNudgeTurn(s);
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(s))).toBe(false);
  });
  it("retires after a finished duel, and the settings switch brings it back", () => {
    const s = memory();
    retireFirstTurnNudge(s);
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(s))).toBe(false);
    resetFirstTurnNudge(s);
    expect(readFirstTurnNudge(s)).toEqual({ dismissed: false, turns: 0 });
    dismissFirstTurnNudge(s);
    resetFirstTurnNudge(s);
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(s))).toBe(true);
  });
  it("never throws when storage does", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(shouldShowFirstTurnNudge(readFirstTurnNudge(broken))).toBe(true);
    expect(() => dismissFirstTurnNudge(broken)).not.toThrow();
    expect(() => countFirstTurnNudgeTurn(broken)).not.toThrow();
  });
});
