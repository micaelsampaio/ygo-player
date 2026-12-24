/**
 * What a card choice is for, in words: "Raigeki Break: choose 1 card to discard", "Choose an attack
 * target", "Pendulum Summon: choose monsters". The server says it (`purpose`, only what this player
 * may know); without it (an older server, an unknown reason) the choice keeps its plain wording.
 */
import type { NameOf, PromptData } from "./assist-prompt";

export interface PromptPurpose {
  for: string;
  /** The card asking. */
  code?: number;
  /** The card's own words for this choice. */
  text?: string;
}

const TO: Record<string, string> = {
  tribute: "to Tribute", discard: "to discard", destroy: "to destroy", banish: "to banish", toGY: "to send to the GY",
  toHand: "to return to the hand", addToHand: "to add to your hand", toDeck: "to return to the Deck",
  normalSummon: "to Normal Summon", specialSummon: "to Special Summon", set: "to Set", equip: "to equip", detach: "to detach",
  control: "to change control of", reveal: "to reveal", place: "to place on the field", position: "to change to another battle position",
  negate: "to negate", stats: "to change the ATK or DEF of", counter: "to place a counter on", attach: "to attach as material",
};
const MATERIAL: Record<string, string> = {
  fusionMaterial: "Fusion Material", synchroMaterial: "Synchro Material", xyzMaterial: "Xyz Material", linkMaterial: "Link Material",
};

/** "1 card", "2 cards", "1–3 cards". A single pick of a choice made pick by pick may be one step of
 * a longer one, so it has no number; above 1 the engine says how many the whole choice takes. */
function counted(prompt: PromptData, one: string, many: string): string {
  const min = prompt.min ?? 1;
  const max = prompt.max ?? min;
  if (prompt.kind === "unselectCard" && min <= 1 && max <= 1) return many;
  if (min !== max) return min === 0 ? `up to ${max} ${max === 1 ? one : many}` : `${min}–${max} ${many}`;
  return `${min} ${min === 1 ? one : many}`;
}

/** The question's words, or null when the server didn't say what it is for. */
export function purposeTitle(prompt: PromptData, nameOf: NameOf): string | null {
  const { purpose } = prompt;
  if (!purpose || typeof purpose.for !== "string") return null;
  const card = purpose.code ? nameOf(purpose.code) : undefined;
  // A question of the card's own ("X: choose 1 card to discard"), or of the game's ("Choose an attack target").
  const asked = (text: string) => (card ? `${card}: ${text}` : text[0].toUpperCase() + text.slice(1));
  if (purpose.for === "pendulum") return "Pendulum Summon: choose monsters";
  if (purpose.for === "attackTarget") return "Choose an attack target";
  if (MATERIAL[purpose.for]) {
    const material = MATERIAL[purpose.for];
    return card ? `Choose ${material} for ${card}` : `Choose ${material}`;
  }
  if (purpose.for === "target") return asked(`choose ${counted(prompt, "target", "targets")}`);
  if (purpose.for === "tribute" && prompt.kind === "tribute" && !card) return null;
  const to = TO[purpose.for];
  if (to) return asked(`choose ${counted(prompt, "card", "cards")} ${to}`);
  if (purpose.text?.trim() && card) return `${card}: ${purpose.text.trim()}`;
  return card ? asked(`choose ${counted(prompt, "card", "cards")}`) : null;
}

/**
 * A pick-by-pick choice's candidates in an order that stays: the engine sends a picked card to the
 * end of its list, so the cards jumped under the pointer. Each with its index in the engine's list.
 */
export function steadyOrder<T extends { ctrl: number; loc: number; seq: number; code: number }>(candidates: readonly T[], player: number): Array<{ card: T; index: number }> {
  return candidates
    .map((card, index) => ({ card, index }))
    .sort((a, b) => Number(a.card.ctrl !== player) - Number(b.card.ctrl !== player)
      || a.card.loc - b.card.loc || a.card.seq - b.card.seq || a.card.code - b.card.code || a.index - b.index);
}
