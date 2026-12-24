import { describe, expect, it } from "vitest";
import { promptSubtitle, type PromptData } from "./assist-prompt";
import { steadyOrder } from "./prompt-purpose";
import { pileTabs } from "../ui/menus/pile-choice/pile-choice";

describe("a card choice (DU-11)", () => {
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
