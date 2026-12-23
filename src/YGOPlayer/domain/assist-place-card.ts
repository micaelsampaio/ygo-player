/**
 * Whose zone the engine asks for ("Choose a zone for Gemini Elf"). The engine's zone question
 * names no card, but the first one after a Summon, a Set or a Spell / Trap from the hand is for
 * that very card. Any later zone question belongs to an effect (the monster it brings back…): no
 * name rather than a wrong one.
 */
import { LOC_HAND } from "./assist-prompt";

interface SentChoice {
  commandType: string;
  data?: Record<string, unknown>;
}

const PLACES_ITS_CARD = new Set(["Normal Summon", "Set Monster", "Set ST", "Special Summon"]);

/**
 * The card the next zone question is for, once `choice` was sent.
 * @param current the one before it (a Tribute or material picked on the way keeps it)
 * @param answeredKind the kind of the prompt `choice` answers, if any
 * @param isSpellTrap whether a code is a Spell or Trap (a monster's effect from the hand places no Spell)
 */
export function cardToPlaceAfter(
  current: number | null,
  choice: SentChoice,
  answeredKind: string | undefined,
  isSpellTrap: (code: number) => boolean,
): number | null {
  if (choice.commandType === "Respond Prompt") return answeredKind === "place" ? null : current;
  const code = Number(choice.data?.id);
  if (!code) return null;
  if (PLACES_ITS_CARD.has(choice.commandType)) return code;
  const fromHand = (Number(choice.data?.loc) & LOC_HAND) !== 0;
  return choice.commandType === "Activate" && fromHand && isSpellTrap(code) ? code : null;
}
