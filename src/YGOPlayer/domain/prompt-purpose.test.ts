import { describe, expect, it } from "vitest";
import { promptSubtitle, promptTitle, type PromptData } from "./assist-prompt";
import { steadyOrder } from "./prompt-purpose";
import { pileTabs } from "../ui/menus/pile-choice/pile-choice";

describe("a card choice (DU-11)", () => {
  it("a pick-by-pick choice says its number when it takes more than one: exactly, up to, a range", () => {
    const byPick = (min: number, max: number, of: string) =>
      promptTitle({ player: 0, msg: 26, kind: "unselectCard", min, max, candidates: [], purpose: { for: of, code: 1 } }, () => "Raigeki Break");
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
