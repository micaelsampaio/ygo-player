/** Which cards a viewer may read, and opening the big card with the text (menus/select-card-highligh-menu.tsx). */
import { HIDDEN_CARD_ID, YGOGameUtils, type Card, type FieldZone } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";

/** Whether the card can be shown: never a hidden one (id 0) or one without data. */
export function canOpenCardDetail(card: Pick<Card, "id" | "name"> | null | undefined): card is Card {
  return !!card && !!card.id && card.id !== HIDDEN_CARD_ID && !!card.name?.trim();
}

/**
 * Whether this viewer may read the card in this zone. Never a card of a hand that isn't shown to
 * them, nor a face-down card on a side they don't see, whatever the client holds about it.
 */
export function mayReadCard(duel: { fields: readonly ({ settings?: { showCards?: boolean; controlCards?: boolean } } | undefined)[] }, card: Card | null | undefined, zone: string): card is Card {
  if (!canOpenCardDetail(card)) return false;
  const inHand = /^H\d?-/.test(zone);
  if (!inHand && !YGOGameUtils.isFaceDown(card)) return true;
  // A pile's zone ("GY", "B", "ED") names no side: its owner's.
  const player = zone.includes("-") ? YGOGameUtils.getZoneData(zone as FieldZone).player : card.originalOwner;
  const settings = duel.fields[player]?.settings;
  return !!settings?.showCards || (!inHand && !!settings?.controlCards);
}

/** Opens the big card with its text (a touch hold, R, a card menu's first row). Nothing is told to the opponent. */
export function openCardDetail(duel: Pick<YGODuel, "events">, card: Card | null | undefined): boolean {
  if (!canOpenCardDetail(card)) return false;
  duel.events.dispatch("set-ui-menu", { group: "card-highlight", type: "selected-card-highlight", data: { duel, card } });
  return true;
}
