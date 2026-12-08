import { describe, expect, it } from "vitest";
import { sectionsFor, type AssistQueryResult } from "../assist-sections";
import { LOC_HAND, LOC_MZONE, LOC_SZONE } from "../assist-prompt";
import { promptTargets, rowHighlightTargets, TONE_COLOR, TONE_CSS } from "./assist-highlights";
import { HIGHLIGHT_COLOR, HIGHLIGHT_CSS } from "../../game/meshes/highlight-frame";

// Item 53 (Ivo): one gold glow = "this card has a legal action right now", from the engine's list
// for the current window.
const duel: any = { ygo: { state: { getCardData: (code: number) => ({ name: `#${code}` }) } } };
const ref = (code: number, loc = LOC_HAND, seq = 0, ctrl = 0) => ({ code, ctrl, loc, seq });
const glowing = (result: AssistQueryResult) => rowHighlightTargets(sectionsFor(duel, result), 0).map((t) => t.code).sort((a, b) => a - b);

describe("which cards glow", () => {
  it("chain response, mixed 8-card hand: only the responses the engine lists glow", () => {
    // Hand: 1-8. Quick ones (a hand trap, a Quick-Play) are 3 and 6; the rest are monsters and
    // Normal Spells with no response. ocgcore's chain window (MSG_SELECT_CHAIN) lists only 3 and 6.
    const result: AssistQueryResult = {
      available: true,
      pending: "chain",
      respond: { activatable: [ref(3), ref(6)], canPass: true, forced: false, chainLength: 1, chain: [ref(90, LOC_SZONE, 0, 1)] },
    };
    expect(glowing(result)).toEqual([3, 6]);
  });

  it("main phase: every card with a legal action glows (activate, quick, summon, set, Special Summon, position)", () => {
    const result: AssistQueryResult = {
      available: true,
      pending: "idle",
      nextPhase: null,
      options: {
        activatable: [ref(1), ref(2)], activatableSpeed: [1, 2],
        summonable: [ref(3)], mset: [ref(3), ref(4)], sset: [ref(5)], spSummon: [ref(6)], reposition: [ref(7, LOC_MZONE, 1)],
        toBattle: true, toEnd: true,
      } as any,
    };
    expect([...new Set(glowing(result))]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("battle phase: attackers and quick effects glow", () => {
    const result: AssistQueryResult = {
      available: true,
      pending: "battle",
      nextPhase: null,
      options: { activatable: [ref(2)], attackable: [ref(7, LOC_MZONE, 1)], toMain2: true, toEnd: true } as any,
    };
    expect(glowing(result)).toEqual([2, 7]);
  });

  it("no blue (or green) glow anywhere: every tone is the one gold", () => {
    expect(Object.values(TONE_COLOR)).toEqual([HIGHLIGHT_COLOR, HIGHLIGHT_COLOR, HIGHLIGHT_COLOR]);
    expect(Object.values(TONE_CSS)).toEqual([HIGHLIGHT_CSS, HIGHLIGHT_CSS, HIGHLIGHT_CSS]);
    const prompt = { player: 0, candidates: [{ code: 1, ctrl: 0, loc: LOC_HAND }] } as any;
    expect(promptTargets(prompt, 0).map((t) => TONE_COLOR[t.tone ?? "play"])).toEqual([HIGHLIGHT_COLOR]);
  });
});
