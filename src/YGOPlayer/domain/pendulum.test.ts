import { describe, expect, it } from "vitest";
import { chainIsLoneScale, isLoneScale, isPendulumSummonOption, otherScaleSeq, placesScale } from "./pendulum";

const PENDULUM = { frameType: "effect_pendulum", type: "Pendulum Effect Monster" };
const SPELL = { frameType: "spell", type: "Spell Card" };
const cards: Record<number, object> = { 1: PENDULUM, 2: SPELL };
const cardOf = (id: number) => cards[id] as never;
const activate = (id: number, chainLink: number, more: object = {}) => ({ type: "Activate", id, chainLink, zone: "S-1", originZone: "H-1", ...more });

describe("placing a scale", () => {
  it("is what the engine calls it, not every activation of a Pendulum card", () => {
    expect(placesScale({ effect: { desc: "1160" } }, PENDULUM)).toBe(true);
    // The Pendulum Effect of a scale already in its zone.
    expect(placesScale({ zone: "S-1", effect: { desc: "123456" } }, PENDULUM)).toBe(false);
    // No word from the engine (a manual duel): from the hand to a Pendulum Zone.
    expect(placesScale({ zone: "S-1", originZone: "H-1" }, PENDULUM)).toBe(true);
    expect(placesScale({ zone: "S-1", originZone: "H-1" }, SPELL)).toBe(false);
  });

  it("alone it is no chain; with a card chained to it, it is Chain Link 1", () => {
    const alone = [activate(1, 1), { type: "Chain Resolved" }, activate(2, 1)];
    expect(isLoneScale(alone, 0, cardOf)).toBe(true);
    expect(isLoneScale(alone, 2, cardOf)).toBe(false);
    expect(isLoneScale([activate(1, 1), activate(2, 2)], 0, cardOf)).toBe(false);
  });

  it("on the board: no number until something is chained", () => {
    const logs = [activate(1, 1)];
    expect(chainIsLoneScale([{ link: 1, id: 1 }], logs, cardOf)).toBe(true);
    expect(chainIsLoneScale([{ link: 1, id: 1 }, { link: 2, id: 2 }], [...logs, activate(2, 2)], cardOf)).toBe(false);
    expect(chainIsLoneScale([], logs, cardOf)).toBe(false);
  });
});

describe("the Pendulum Summon option", () => {
  it("is the Special Summon the engine offers on a scale in its zone", () => {
    expect(isPendulumSummonOption({ loc: 8, seq: 0 }, PENDULUM)).toBe(true);
    expect(isPendulumSummonOption({ loc: 2, seq: 0 }, PENDULUM)).toBe(false);
    expect(isPendulumSummonOption({ loc: 8, seq: 2 }, PENDULUM)).toBe(false);
    expect(isPendulumSummonOption({ loc: 8, seq: 0 }, SPELL)).toBe(false);
    expect([otherScaleSeq(0), otherScaleSeq(4), otherScaleSeq(2)]).toEqual([4, 0, null]);
  });
});
