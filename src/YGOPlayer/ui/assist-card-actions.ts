/**
 * Assisted Mode, Master Duel style: the engine's legal moves for ONE card, for its own card
 * menu (Activate, Normal Summon, Special Summon, Set, Change Position, Attack). Built from the
 * same rows the options panel lists (assist-sections.ts), so a click sends exactly what the
 * panel would. Pure — no three.js, no React.
 */
import type { YGODuel } from "../core/YGODuel";
import type { AssistQueryResult } from "../domain/assist-query";
import { zoneToLocation } from "../domain/assist-routing";
import { otherScaleSeq, PENDULUM_SUMMON } from "../domain/pendulum";
import { LOC_MZONE, LOC_SZONE } from "./assist-prompt";
import { OptionData, OptionRow, sectionsFor } from "./assist-sections";

export interface CardActionRow {
  key: string;
  label: string;
  commandType: string;
  data: OptionData;
  /** Copies / effects folded into the row (two Activate effects of one card: 2). */
  count: number;
}

const LABELS: Record<string, string> = {
  "Activate": "Activate",
  "Normal Summon": "Normal Summon",
  "Special Summon": "Special Summon",
  "Set Monster": "Set",
  "Set ST": "Set",
  "Change Card Position": "Change Position",
  "Attack": "Attack",
};

/** The order a card's moves are listed in (Master Duel puts summons first, then effects). */
const ORDER = ["Normal Summon", "Special Summon", "Activate", "Set Monster", "Set ST", "Change Card Position", "Attack"];

/** Whether `row` is about the card with `code` in `zone` (a ygo zone: "H-2", "M-3", "GY", "ED"…). */
export function rowMatchesCard(row: Pick<OptionRow, "code" | "data" | "summon">, code: number, zone: string | null | undefined): boolean {
  const where = zoneToLocation(zone);
  if (!where) return false;
  // The Pendulum Summon is both scales' move; the engine lists it on one of them.
  if (row.summon === PENDULUM_SUMMON) {
    const seq = typeof row.data?.seq === "number" ? row.data.seq : -1;
    return (where.loc & LOC_SZONE) !== 0 && (where.seq === seq ? row.code === code : where.seq === otherScaleSeq(seq));
  }
  if (row.code !== code) return false;
  const loc = typeof row.data?.loc === "number" ? row.data.loc : null;
  // Normal Summon / Set rows carry only the code: they are hand cards.
  if (loc === null) return (where.loc & 0x02) !== 0;
  if ((loc & where.loc) === 0) return false;
  const onField = (loc & (LOC_MZONE | LOC_SZONE)) !== 0;
  // A field card is one exact zone; elsewhere (hand, GY, Extra Deck) any copy is the same move.
  if (onField && where.seq !== null && typeof row.data?.seq === "number") return row.data.seq === where.seq;
  return true;
}

/**
 * The engine's moves for this card right now, labelled for a card menu. Empty while the engine
 * holds a prompt (that is answered in its own dialog) or has nothing for the card.
 */
export function cardActionRows(duel: YGODuel, result: AssistQueryResult | null, code: number, zone: string | null | undefined): CardActionRow[] {
  if (!result || !result.available || result.pending === "prompt") return [];
  const rows = sectionsFor(duel, result)
    .flatMap((section) => section.rows)
    .filter((row) => row.code !== undefined && rowMatchesCard(row, code, zone));
  const seen = new Set<string>();
  const out: CardActionRow[] = [];
  for (const row of rows.sort((a, b) => ORDER.indexOf(a.commandType) - ORDER.indexOf(b.commandType))) {
    const base = LABELS[row.commandType] ?? row.commandType;
    // A Special Summon from the Extra Deck names its kind ("Link Summon"), an Activate in a
    // chain window says it chains.
    const label = row.summon ? row.summon
      : row.commandType === "Special Summon" && row.where ? `${row.where} Summon`
      : row.commandType === "Activate" && result.pending === "chain" ? "Chain: Activate"
        : base;
    if (seen.has(row.key)) continue;
    seen.add(row.key);
    out.push({ key: row.key, label, commandType: row.commandType, data: row.data, count: row.count });
  }
  return out;
}

/**
 * Master Duel style card menus: the engine's moves first, the free-play moves folded away.
 * On for bot duels with Assisted Mode (where the engine runs every rule).
 */
export function isMasterDuelStyle(duel: Pick<YGODuel, "assist" | "ygo"> | null | undefined): boolean {
  const options = duel?.ygo?.options as { assistedMode?: boolean; botDuel?: unknown } | undefined;
  return !!duel?.assist && !!options?.assistedMode && !!options?.botDuel;
}

export const NO_MOVES_TEXT = "No moves for this card right now";
export const CHECKING_MOVES_TEXT = "Checking this card's moves…";
export const WAITING_ENGINE_TEXT = "Waiting for the engine…";
export const OPPONENT_TURN_TEXT = "It's your opponent's turn: nothing to do with this card now.";
export const CANT_ATTACK_TEXT = "It can't attack now: it already attacked this turn, or isn't in Attack Position.";
export const PROMPT_OPEN_TEXT = "Finish the open choice first, then this card's moves come back.";
export const CHAIN_OPEN_TEXT = "A chain window is open: answer it first, then you can attack.";

/**
 * Why a card menu has no engine moves, so an empty menu never reads as "this card can't" when the
 * options are only late: still being asked for, or from a moment the board isn't at (the board
 * shows another phase than the options were built in, an undo / a chain still catching up).
 */
export function noMovesText(
  result: AssistQueryResult | null | undefined,
  view: { inFlight: number; boardPhase?: string; localTurn: boolean; fieldMonster?: boolean },
): string {
  if (view.inFlight > 0) return CHECKING_MOVES_TEXT;
  if (!result || !result.available) return view.localTurn ? WAITING_ENGINE_TEXT : OPPONENT_TURN_TEXT;
  const shownPhase = (result as { ygoPhase?: string }).ygoPhase;
  if (shownPhase && view.boardPhase && shownPhase !== view.boardPhase) return WAITING_ENGINE_TEXT;
  // The engine is in the middle of something (item 39): an effect's or an attack's choice, or a
  // chain window in your Battle Phase. Attacks are offered again once it is answered.
  if (result.pending === "prompt") return PROMPT_OPEN_TEXT;
  if (result.pending === "chain" && view.localTurn && view.fieldMonster && view.boardPhase === "Battle") return CHAIN_OPEN_TEXT;
  // Your Battle Phase, the engine's current list: a monster of yours it doesn't list as an attacker.
  if (result.pending === "battle" && view.localTurn && view.fieldMonster) return CANT_ATTACK_TEXT;
  return NO_MOVES_TEXT;
}
