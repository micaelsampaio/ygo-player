import { describe, expect, it } from "vitest";
import { shownStats } from "./card-stats-dialog";

describe("shownStats", () => {
  it("reads a missing ATK / DEF as 0 and a missing level as 1 (what the fields show), so Apply sees no change", () => {
    expect(shownStats({})).toEqual({ atk: 0, def: 0, level: 1 });
  });

  it("gives the card's own numbers when it has them", () => {
    expect(shownStats({ currentAtk: 2500, currentDef: 2100, currentLevel: 7 })).toEqual({ atk: 2500, def: 2100, level: 7 });
  });
});
