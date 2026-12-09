import { describe, expect, it } from "vitest";
import { timelineAllowed } from "./timeline-allowed";

describe("timelineAllowed (ygo-core item 86e)", () => {
  it("is off between two people with hidden information", () => {
    expect(timelineAllowed({ hiddenInfoClient: true })).toBe(false);
    expect(timelineAllowed({ hiddenInfo: true, botDuel: false })).toBe(false);
  });
  it("stays on in bot, solo and allowing rooms, and without hidden information", () => {
    expect(timelineAllowed({ hiddenInfoClient: true, botDuel: true })).toBe(true);
    expect(timelineAllowed({ hiddenInfoClient: true, solo: true })).toBe(true);
    expect(timelineAllowed({ hiddenInfoClient: true, allowClientUndo: true })).toBe(true);
    expect(timelineAllowed({})).toBe(true);
    expect(timelineAllowed(undefined)).toBe(true);
  });
});
