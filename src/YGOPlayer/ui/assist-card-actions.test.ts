import { describe, expect, it } from "vitest";
import { CANT_ATTACK_TEXT, CHAIN_OPEN_TEXT, CHECKING_MOVES_TEXT, PROMPT_OPEN_TEXT, cardActionRows, isMasterDuelStyle, NO_MOVES_TEXT, noMovesText, OPPONENT_TURN_TEXT, rowMatchesCard, WAITING_ENGINE_TEXT } from "./assist-card-actions";
import { LOC_EXTRA, LOC_GRAVE, LOC_HAND, LOC_MZONE, LOC_SZONE } from "./assist-prompt";

const CARDS: Record<number, { name: string; type: string }> = {
  100: { name: "Chamber Dragonmaid", type: "Effect Monster" },
  200: { name: "Striker Dragon", type: "Link Monster" },
  300: { name: "Dragonmaid Changeover", type: "Spell Card" },
};
const duel: any = { ygo: { state: { getCardData: (code: number) => CARDS[code] } } };
const ref = (code: number, loc: number, seq = 0) => ({ code, ctrl: 0, loc, seq });

const idle = (o: Partial<Record<string, unknown[]>>) => ({
  available: true, pending: "idle",
  options: { summonable: [], spSummon: [], reposition: [], mset: [], sset: [], activatable: [], toBattle: true, toEnd: true, ...o },
  nextPhase: "Battle",
}) as any;

describe("cardActionRows", () => {
  it("lists only the clicked card's moves, summons first, labelled for a menu", () => {
    const result = idle({ summonable: [ref(100, LOC_HAND)], mset: [ref(100, LOC_HAND)], activatable: [ref(300, LOC_HAND)] });
    expect(cardActionRows(duel, result, 100, "H-1").map((r) => r.label)).toEqual(["Normal Summon", "Set"]);
    expect(cardActionRows(duel, result, 300, "H-2").map((r) => r.label)).toEqual(["Activate"]);
  });

  it("names the Extra Deck summon kind and only offers it from the Extra Deck", () => {
    const result = idle({ spSummon: [ref(200, LOC_EXTRA)] });
    expect(cardActionRows(duel, result, 200, "ED")).toMatchObject([{ label: "Link Summon", commandType: "Special Summon", data: { id: 200, loc: LOC_EXTRA } }]);
    expect(cardActionRows(duel, result, 200, "GY")).toEqual([]);
  });

  it("tells field copies apart by zone", () => {
    const result = idle({ activatable: [ref(100, LOC_MZONE, 2)] });
    expect(cardActionRows(duel, result, 100, "M-3").map((r) => r.label)).toEqual(["Activate"]);
    expect(cardActionRows(duel, result, 100, "M-1")).toEqual([]);
  });

  it("says a chain window's activation chains, and offers nothing while a prompt is held", () => {
    const chain = { available: true, pending: "chain", respond: { activatable: [ref(100, LOC_GRAVE)], canPass: true, forced: false, chainLength: 1 } } as any;
    expect(cardActionRows(duel, chain, 100, "GY").map((r) => r.label)).toEqual(["Chain: Activate"]);
    expect(cardActionRows(duel, { available: true, pending: "prompt", prompt: { kind: "yesNo" } } as any, 100, "GY")).toEqual([]);
    expect(cardActionRows(duel, null, 100, "GY")).toEqual([]);
  });
});

describe("cardActionRows: Battle Phase attacks on the card's own menu (item 25c)", () => {
  // Ivo's turn-2 board, his side (ygo-core player 1): Aruha M2-1, Abominable M2-3, Yama in the EMZ (ocgcore seq 5 = EMZ2-2).
  const ARUHA = 26236560, ABOMINABLE = 1966438, YAMA = 24269961;
  const names: Record<number, { name: string; type: string }> = {
    [ARUHA]: { name: "Unchained Twins - Aruha", type: "Effect Monster" },
    [ABOMINABLE]: { name: "Abominable Unchained Soul", type: "Effect Monster" },
    [YAMA]: { name: "Unchained Soul Lord of Yama", type: "Link Monster" },
  };
  const board: any = { ygo: { state: { getCardData: (code: number) => names[code] } } };
  const battle = (attackable: any[]) => ({ available: true, pending: "battle", ygoPhase: "Battle", nextPhase: "Main Phase 2", options: { attackable, activatable: [], toMain2: false, toEnd: false } }) as any;
  const all = [ref(ARUHA, LOC_MZONE, 0), ref(ABOMINABLE, LOC_MZONE, 2), ref(YAMA, LOC_MZONE, 5)];

  it("every attacker the engine lists has Attack on its menu (it was 'No moves for this card right now')", () => {
    const result = battle(all);
    expect(cardActionRows(board, result, ABOMINABLE, "M2-3")).toMatchObject([{ label: "Attack", commandType: "Attack", data: { attackingId: ABOMINABLE, loc: LOC_MZONE, seq: 2 } }]);
    expect(cardActionRows(board, result, ARUHA, "M2-1").map((r) => r.label)).toEqual(["Attack"]);
    expect(cardActionRows(board, result, YAMA, "EMZ2-2").map((r) => r.label)).toEqual(["Attack"]);
  });

  it("after the first attack the others keep theirs; the one that attacked has none", () => {
    const result = battle(all.slice(1));
    expect(cardActionRows(board, result, ARUHA, "M2-1")).toEqual([]);
    expect(cardActionRows(board, result, ABOMINABLE, "M2-3").map((r) => r.label)).toEqual(["Attack"]);
    expect(cardActionRows(board, result, YAMA, "EMZ2-2").map((r) => r.label)).toEqual(["Attack"]);
  });

  it("two copies of one card: each zone its own row (the server holds the attack to that copy)", () => {
    const result = battle([ref(ABOMINABLE, LOC_MZONE, 2)]);
    expect(cardActionRows(board, result, ABOMINABLE, "M2-3").map((r) => r.label)).toEqual(["Attack"]);
    expect(cardActionRows(board, result, ABOMINABLE, "M2-4")).toEqual([]);
  });
});

describe("noMovesText: an empty card menu says why", () => {
  const battle = { available: true, pending: "battle", ygoPhase: "Battle", options: { attackable: [], activatable: [] } } as any;
  it("still asking, the engine elsewhere, the opponent's turn, or really nothing", () => {
    expect(noMovesText(battle, { inFlight: 1, boardPhase: "Battle", localTurn: true })).toBe(CHECKING_MOVES_TEXT);
    expect(noMovesText({ available: false } as any, { inFlight: 0, boardPhase: "Battle", localTurn: true })).toBe(WAITING_ENGINE_TEXT);
    expect(noMovesText({ available: false } as any, { inFlight: 0, boardPhase: "Battle", localTurn: false })).toBe(OPPONENT_TURN_TEXT);
    expect(noMovesText(null, { inFlight: 0, localTurn: true })).toBe(WAITING_ENGINE_TEXT);
    // Options built for another phase than the board shows (an undo, a chain catching up).
    expect(noMovesText({ ...battle, ygoPhase: "Main Phase 1" }, { inFlight: 0, boardPhase: "Battle", localTurn: true })).toBe(WAITING_ENGINE_TEXT);
    expect(noMovesText(battle, { inFlight: 0, boardPhase: "Battle", localTurn: true })).toBe(NO_MOVES_TEXT);
    // Your Battle Phase, a monster the engine doesn't list as an attacker.
    expect(noMovesText(battle, { inFlight: 0, boardPhase: "Battle", localTurn: true, fieldMonster: true })).toBe(CANT_ATTACK_TEXT);
  });

  it("names the open choice or chain window that holds the attacks back (item 39), never a bare 'No moves'", () => {
    const view = { inFlight: 0, boardPhase: "Battle", localTurn: true, fieldMonster: true };
    const prompt = { available: true, pending: "prompt", ygoPhase: "Battle", prompt: { kind: "card" } } as any;
    const chain = { available: true, pending: "chain", ygoPhase: "Battle", respond: { activatable: [], canPass: true, forced: false, chainLength: 0 } } as any;
    expect(noMovesText(prompt, view)).toBe(PROMPT_OPEN_TEXT);
    expect(noMovesText(chain, view)).toBe(CHAIN_OPEN_TEXT);
    // A chain window outside the Battle Phase, or on a hand card: nothing about attacking.
    expect(noMovesText({ ...chain, ygoPhase: "Main Phase 1" }, { ...view, boardPhase: "Main Phase 1" })).toBe(NO_MOVES_TEXT);
    expect(noMovesText(chain, { ...view, fieldMonster: false })).toBe(NO_MOVES_TEXT);
  });
});

describe("rowMatchesCard", () => {
  it("matches code-only rows (Normal Summon, Set) to hand cards only", () => {
    expect(rowMatchesCard({ code: 1, data: { id: 1 } }, 1, "H-3")).toBe(true);
    expect(rowMatchesCard({ code: 1, data: { id: 1 } }, 1, "M-1")).toBe(false);
  });
});

describe("isMasterDuelStyle", () => {
  it("is on for assisted bot duels only", () => {
    expect(isMasterDuelStyle({ assist: {}, ygo: { options: { assistedMode: true, botDuel: true } } } as any)).toBe(true);
    expect(isMasterDuelStyle({ assist: {}, ygo: { options: { assistedMode: true } } } as any)).toBe(false);
    expect(isMasterDuelStyle({ ygo: { options: { assistedMode: true, botDuel: true } } } as any)).toBe(false);
  });
});

describe("cardActionRows on Set Spells/Traps", () => {
  it("offers Activate on a Set card in its Spell/Trap zone, as the engine lists it", () => {
    const result = idle({ activatable: [{ code: 300, ctrl: 0, loc: LOC_SZONE, seq: 0, pos: 10 }] });
    expect(cardActionRows(duel, result, 300, "S-1").map((r) => r.label)).toEqual(["Activate"]);
    expect(cardActionRows(duel, result, 300, "S-2")).toEqual([]);
  });
});
