import { describe, expect, it } from "vitest";
import type { YGODuel } from "../core/YGODuel";
import type { AssistQueryResult } from "../domain/assist-query";
import { cardActionRows } from "./assist-card-actions";

const CARDS: Record<number, object> = {
  1: { name: "Dragonpulse Magician", type: "Pendulum Normal Monster", frameType: "normal_pendulum" },
  2: { name: "Flash Knight", type: "Pendulum Normal Monster", frameType: "normal_pendulum" },
  3: { name: "Kirin", type: "Effect Monster", frameType: "effect" },
};
const duel = { ygo: { state: { getCardData: (code: number) => CARDS[code] } } } as unknown as YGODuel;
const idle = (spSummon: object[]) => ({
  available: true, pending: "idle", nextPhase: "End", ygoPhase: "Main Phase 1",
  options: { summonable: [], spSummon, reposition: [], mset: [], sset: [], activatable: [], activatableSpeed: [] },
}) as unknown as AssistQueryResult;
const SCALE_OPTION = { code: 1, ctrl: 0, loc: 8, seq: 0, pos: 5 };

describe("a Pendulum Summon is called that (DU-09)", () => {
  it("in the menu of either scale, sending what the engine offered; in no other card's", () => {
    const menu = (code: number, zone: string) => cardActionRows(duel, idle([SCALE_OPTION]), code, zone).map((r) => [r.label, r.data]);
    const summon = ["Pendulum Summon", { id: 1, ctrl: 0, loc: 8, seq: 0 }];
    expect(menu(1, "S-1")).toEqual([summon]);
    expect(menu(2, "S-5")).toEqual([summon]);
    expect(menu(3, "S-3")).toEqual([]);
    expect(menu(1, "H-1")).toEqual([]);
  });
});
