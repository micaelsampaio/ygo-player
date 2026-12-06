import { describe, expect, it } from "vitest";
import { ASSIST_WORKING_TEXT, assistFeedback } from "./assist-feedback";

describe("assistFeedback: a move in flight and a refusal are always visible (item 25)", () => {
  it("a refusal shows with the panel collapsed too (the Master Duel style folds it)", () => {
    expect(assistFeedback({ pendingKey: null, error: "That monster can't attack right now.", collapsed: true }).error).toBe("That monster can't attack right now.");
    expect(assistFeedback({ pendingKey: null, error: "x", collapsed: false }).error).toBe("x");
    expect(assistFeedback({ pendingKey: null, error: null, collapsed: true })).toEqual({ working: null, error: null });
  });

  it("a move from the board (card menu, attack sword, Master Duel card menu) shows it is being worked on", () => {
    expect(assistFeedback({ pendingKey: "menu", error: null, collapsed: false }).working).toBe(ASSIST_WORKING_TEXT);
    expect(assistFeedback({ pendingKey: "card:Attack:24269961", error: null, collapsed: false }).working).toBe(ASSIST_WORKING_TEXT);
    // A panel row has its own spinner; folded, the line stands in for it.
    expect(assistFeedback({ pendingKey: "Attack:24269961", error: null, collapsed: false }).working).toBeNull();
    expect(assistFeedback({ pendingKey: "Attack:24269961", error: null, collapsed: true }).working).toBe(ASSIST_WORKING_TEXT);
  });
});
