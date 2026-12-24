import { describe, expect, it } from "vitest";
import { promptSubtitle, promptTitle, type PromptData } from "./assist-prompt";
import { steadyOrder } from "./prompt-purpose";
import { pileTabs } from "../ui/menus/pile-choice/pile-choice";

const NAMES: Record<number, string> = { 1: "Raigeki Break", 2: "Mystical Space Typhoon", 3: "Decode Talker" };
const title = (purpose: PromptData["purpose"], over: Partial<PromptData> = {}) =>
  promptTitle({ player: 0, msg: 15, kind: "card", min: 1, max: 1, candidates: [], purpose, ...over }, (code) => NAMES[code]);

describe("what a card choice is for (DU-11)", () => {
  it("says which card asks and what happens to the choice", () => {
    expect(title({ for: "discard", code: 1 })).toBe("Raigeki Break: choose 1 card to discard");
    expect(title({ for: "destroy", code: 2 })).toBe("Mystical Space Typhoon: choose 1 card to destroy");
    expect(title({ for: "target", code: 2 }, { min: 2, max: 2 })).toBe("Mystical Space Typhoon: choose 2 targets");
    expect(title({ for: "addToHand", code: 1 }, { min: 1, max: 3 })).toBe("Raigeki Break: choose 1–3 cards to add to your hand");
    expect(title({ for: "banish", code: 1 }, { min: 0, max: 2 })).toBe("Raigeki Break: choose up to 2 cards to banish");
  });

  it("an attack target, a material, a hand limit discard, the Pendulum Summon", () => {
    expect(title({ for: "attackTarget" })).toBe("Choose an attack target");
    expect(title({ for: "linkMaterial", code: 3 }, { kind: "unselectCard" })).toBe("Choose Link Material for Decode Talker");
    expect(title({ for: "discard" }, { min: 2, max: 2 })).toBe("Choose 2 cards to discard");
    expect(title({ for: "pendulum" }, { kind: "unselectCard" })).toBe("Pendulum Summon: choose monsters");
    expect(title({ for: "tribute" }, { kind: "tribute" })).toBe("Choose a monster to Tribute");
  });

  it("the card's own words when the game has none; the plain wording when nothing was sent", () => {
    expect(title({ for: "choose", code: 1, text: "Select 1 card to keep" })).toBe("Raigeki Break: Select 1 card to keep");
    expect(title({ for: "choose", code: 1 })).toBe("Raigeki Break: choose 1 card");
    expect(title(undefined)).toBe("Choose 1 card");
    expect(title({ for: "something new" })).toBe("Choose 1 card");
    // A card this client has no name for is not shown as a number.
    expect(title({ for: "discard", code: 999 })).toBe("Choose 1 card to discard");
  });

  it("a pick-by-pick choice says its number when it takes more than one: exactly, up to, a range", () => {
    const byPick = (min: number, max: number, of: string, code = 1) => title({ for: of, code }, { kind: "unselectCard", min, max });
    expect(byPick(3, 3, "tribute")).toBe("Raigeki Break: choose 3 cards to Tribute");
    expect(byPick(2, 2, "target")).toBe("Raigeki Break: choose 2 targets");
    expect(byPick(0, 2, "banish")).toBe("Raigeki Break: choose up to 2 cards to banish");
    expect(byPick(1, 3, "specialSummon")).toBe("Raigeki Break: choose 1–3 cards to Special Summon");
    expect(byPick(2, 2, "choose")).toBe("Raigeki Break: choose 2 cards");
    // One pick can be a step of a longer choice: "1 card" could be wrong.
    expect(byPick(1, 1, "tribute")).toBe("Raigeki Break: choose cards to Tribute");
  });

  it("a pick-by-pick choice counts the picks and keeps its cards where they are", () => {
    const squire = { code: 61, ctrl: 0, loc: 2, seq: 0, pos: 0 };
    const crusader = { code: 24, ctrl: 0, loc: 2, seq: 1, pos: 0 };
    // The engine puts the picked card last.
    const after = [crusader, { ...squire, selected: true }];
    expect(steadyOrder([squire, crusader], 0).map((c) => c.card.code)).toEqual([61, 24]);
    expect(steadyOrder(after, 0).map((c) => [c.card.code, c.index])).toEqual([[61, 1], [24, 0]]);
    const prompt: PromptData = { player: 0, msg: 26, kind: "unselectCard", min: 1, max: 1, candidates: after };
    expect(promptSubtitle(prompt, () => undefined)).toBe("1 picked");
    const inExtra = { ...prompt, candidates: after.map((c) => ({ ...c, loc: 0x40 })) };
    expect(pileTabs(inExtra)[0].choices.map((c) => c.code)).toEqual([61, 24]);
  });
});
