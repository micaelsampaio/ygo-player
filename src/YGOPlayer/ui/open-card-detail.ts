/**
 * Opens the card detail dialog (menus/select-card-highligh-menu.tsx) for an activation: from the
 * activation banner or a duel log activation row (item 59), the activated effect underlined.
 * The same dialog as a long-press; it sits over the board and the Assisted Mode panel, which
 * stays as it was underneath (closing it returns to the prompt).
 */
import { HIDDEN_CARD_ID, type Card } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import type { TextRange } from "../domain/activated-effect";

/** Whether the card can be shown: never a hidden one (id 0) or one without data. */
export function canOpenCardDetail(card: Pick<Card, "id" | "name"> | null | undefined): card is Card {
  return !!card && !!card.id && card.id !== HIDDEN_CARD_ID && !!card.name?.trim();
}

export function openActivatedCardDetail(
  duel: Pick<YGODuel, "events">,
  card: Card | null | undefined,
  highlight: TextRange[] | undefined,
): boolean {
  if (!canOpenCardDetail(card)) return false;
  duel.events.dispatch("set-ui-menu", {
    group: "card-highlight",
    type: "selected-card-highlight",
    // thinking: the "thinking pause" while it's open (detail-thinking.ts).
    data: { duel, card, highlight: highlight?.length ? highlight : undefined, thinking: true },
  });
  return true;
}
