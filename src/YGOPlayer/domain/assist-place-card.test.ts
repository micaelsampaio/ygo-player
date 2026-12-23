import { describe, expect, it } from "vitest";
import { cardToPlaceAfter } from "./assist-place-card";

const SPELL = 500;
const MONSTER = 700;
const isSpellTrap = (code: number) => code === SPELL;
const after = (current: number | null, commandType: string, data: Record<string, unknown> = {}, answered?: string) =>
  cardToPlaceAfter(current, { commandType, data }, answered, isSpellTrap);

describe("cardToPlaceAfter", () => {
  it("a Summon or a Set asks for that card's zone", () => {
    for (const type of ["Normal Summon", "Set Monster", "Special Summon"]) expect(after(null, type, { id: MONSTER, loc: 2 })).toBe(MONSTER);
    expect(after(null, "Set ST", { id: SPELL, loc: 2 })).toBe(SPELL);
  });

  it("a Spell activated from the hand goes to a zone; a monster's effect, or a card already Set, doesn't", () => {
    expect(after(null, "Activate", { id: SPELL, loc: 2 })).toBe(SPELL);
    expect(after(null, "Activate", { id: MONSTER, loc: 2 })).toBeNull();
    expect(after(null, "Activate", { id: SPELL, loc: 8 })).toBeNull();
  });

  it("the Tributes and materials on the way keep it, the zone answered ends it", () => {
    expect(after(MONSTER, "Respond Prompt", { indices: [0] }, "tribute")).toBe(MONSTER);
    expect(after(MONSTER, "Respond Prompt", { index: 1 }, "unselectCard")).toBe(MONSTER);
    // The effect's own zone question (the monster a Spell brings back) names no card.
    expect(after(SPELL, "Respond Prompt", {}, "place")).toBeNull();
  });

  it("anything else forgets it", () => {
    expect(after(MONSTER, "Pass")).toBeNull();
    expect(after(MONSTER, "Duel Phase", { phase: "End" })).toBeNull();
  });
});
