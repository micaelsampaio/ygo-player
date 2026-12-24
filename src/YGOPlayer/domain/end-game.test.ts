import { describe, expect, it } from "vitest";
import { endReason, type EndBoard } from "./end-game";

const board = (over: Partial<EndBoard>): EndBoard => ({ loser: 1, names: ["Ana", "Rui"], lifePoints: [8000, 8000], localPlayer: 0, rulesCanEnd: false, surrendered: false, deckLeft: 20, ...over });

describe("endReason", () => {
  it.each<[string, Partial<EndBoard>, string | null]>([
    ["the other player surrendered", {}, "Rui surrendered."],
    ["you surrendered", { loser: 0, surrendered: true }, "You surrendered."],
    ["you lost without pressing Surrender (the server ended it)", { loser: 0 }, null],
    ["a spectator sees who surrendered", { localPlayer: undefined, loser: 0 }, "Ana surrendered."],
    ["0 life points of the other player", { lifePoints: [100, 0] }, "Rui's life points reached 0."],
    ["0 life points of your own", { loser: 0, lifePoints: [0, 100] }, "Your life points reached 0."],
    ["both at 0", { lifePoints: [0, 0] }, "Both players' life points reached 0."],
    ["bot duel, no card to draw", { rulesCanEnd: true, deckLeft: 0 }, "Rui had no card left to draw."],
    ["bot duel, you had no card to draw", { rulesCanEnd: true, loser: 0, deckLeft: 0 }, "You had no card left to draw."],
    ["bot duel, a card's win", { rulesCanEnd: true }, "The rules ended the duel."],
    ["bot duel, you surrendered", { rulesCanEnd: true, loser: 0, surrendered: true }, "You surrendered."],
    ["watching a bot duel: a surrender or the rules, nobody here can tell", { rulesCanEnd: true, localPlayer: undefined, loser: 0 }, null],
    ["watching a bot duel, the Deck happens to be empty", { rulesCanEnd: true, localPlayer: undefined, loser: 0, deckLeft: 0 }, null],
    ["watching a bot duel, 0 life points", { rulesCanEnd: true, localPlayer: undefined, loser: 0, lifePoints: [0, 100] }, "Ana's life points reached 0."],
    ["a replay can't tell a surrender from a player who left", { unsure: true, localPlayer: undefined }, null],
    ["a replay still says 0 life points", { unsure: true, localPlayer: undefined, lifePoints: [100, 0] }, "Rui's life points reached 0."],
    ["no name", { names: [] }, "The other player surrendered."],
  ])("%s", (_name, over, reason) => {
    expect(endReason(board(over))).toBe(reason);
  });
});
