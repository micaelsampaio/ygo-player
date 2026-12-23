import { describe, expect, it } from "vitest";
import { YGOClientType, YGODuelEvents } from "ygo-core";
import { drawDue, drawsByHand, type ManualDrawDuel } from "./manual-draw";

const { DuelTurn, DrawCardFromDeck, DuelPhase } = YGODuelEvents.LogType;

function duel({ options = {}, turn = 3, turnPlayer = 0, phase = "Draw", deck = 30, logs = [{ type: DuelTurn, player: 0 }], client = YGOClientType.PLAYER, gameMode = "DUEL", playerIndex = 0, solo = false }: {
  options?: object; turn?: number; turnPlayer?: number; phase?: string; deck?: number; logs?: { type: string; player: number }[]; client?: YGOClientType; gameMode?: string; playerIndex?: number; solo?: boolean;
} = {}): ManualDrawDuel {
  const pile = { mainDeck: new Array(deck).fill({}) };
  return {
    // controlOpponentCards: the server says so for every room.
    ygo: { options: { controlOpponentCards: true, ...options }, state: { turn, turnPlayer, phase, fields: [pile, pile] }, duelLog: { logs } },
    client: { type: client }, config: { gameMode }, perspective: { playerIndex },
    fields: [{ settings: { controlCards: solo || playerIndex === 0 } }, { settings: { controlCards: solo || playerIndex === 1 } }],
  };
}

describe("drawDue: whose turn draw is still to make", () => {
  it("mine, in my Draw Phase, until I drew this turn; undoing the draw brings it back", () => {
    expect(drawDue(duel())).toBe(0);
    const logs = [{ type: DrawCardFromDeck, player: 0 }, { type: DuelTurn, player: 0 }, { type: DuelPhase, player: 0 }];
    // The draw before this turn was the last one's.
    expect(drawDue(duel({ logs }))).toBe(0);
    expect(drawDue(duel({ logs: [...logs, { type: DrawCardFromDeck, player: 0 }] }))).toBeNull();
    // A card the other player drew in my turn isn't my draw.
    expect(drawDue(duel({ logs: [...logs, { type: DrawCardFromDeck, player: 1 }] }))).toBe(0);
  });

  it.each([
    ["the opponent's turn", { turnPlayer: 1 }],
    ["another phase", { phase: "Main Phase 1" }],
    ["turn 1: who goes first doesn't draw", { turn: 1 }],
    ["an empty deck", { deck: 0 }],
    ["an Assisted duel (the engine draws)", { options: { assistedMode: true } }],
    ["a bot duel", { options: { botDuel: true } }],
    ["a spectator", { client: YGOClientType.SPECTATOR, playerIndex: -1 }],
    ["a replay", { gameMode: "REPLAY" }],
  ])("nobody's in %s", (_label, over) => {
    expect(drawDue(duel(over))).toBeNull();
  });

  it("solo play: the turn player's, on either side", () => {
    expect(drawDue(duel({ solo: true, turnPlayer: 1 }))).toBe(1);
  });
});

describe("drawsByHand: an opened deck's Draw", () => {
  it("my own deck in a manual duel, in any phase; never the opponent's", () => {
    expect(drawsByHand(duel({ phase: "Main Phase 1" }), 0)).toBe(true);
    expect(drawsByHand(duel(), 1)).toBe(false);
    expect(drawsByHand(duel({ solo: true }), 1)).toBe(true);
    expect(drawsByHand(duel({ options: { botDuel: true } }), 0)).toBe(false);
    expect(drawsByHand(duel({ gameMode: "REPLAY" }), 0)).toBe(false);
  });
});
