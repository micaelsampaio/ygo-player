import { describe, expect, it } from "vitest";
import { moveInGrid, readCardNames } from "./card-names";

describe("readCardNames: what duel:assist:names answers", () => {
  it("names, with whether there are others", () => {
    const names = [{ id: 1, name: "Ash", type: "Effect Monster", frameType: "effect" }];
    expect(readCardNames({ available: true, names, more: true })).toEqual({ kind: "names", names, more: true });
    expect(readCardNames({ available: true, names: [] })).toEqual({ kind: "names", names: [], more: false });
    expect(readCardNames({ available: true, names: [null, { id: "1", name: "x" }, ...names] })).toMatchObject({ names });
  });

  it("the question is gone, too many questions, no answer", () => {
    expect(readCardNames({ available: false })).toEqual({ kind: "gone" });
    expect(readCardNames({ available: false, error: "rate limit" })).toEqual({ kind: "rate-limit" });
    for (const other of [undefined, null, new Error("No connection"), { error: "The connection was lost" }, { available: false, error: "busy" }, { available: true }]) {
      expect(readCardNames(other)).toEqual({ kind: "failed" });
    }
  });
});

it("moveInGrid: the arrows walk 7 cards in rows of 3, and up from the first row leaves them", () => {
  expect(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].map((key) => moveInGrid(key, 4, 7, 3))).toEqual([5, 3, 6, 1]);
  expect(moveInGrid("ArrowUp", 2, 7, 3)).toBe(-1);
  expect(moveInGrid("ArrowRight", 6, 7, 3)).toBe(6);
  expect(moveInGrid("ArrowLeft", 0, 7, 3)).toBe(0);
  expect(moveInGrid("Enter", 0, 7, 3)).toBeNull();
});
