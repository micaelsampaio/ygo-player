/** Which cards a viewer may read, and opening the big card with the text (menus/select-card-highligh-menu.tsx). */
import { HIDDEN_CARD_ID, YGOGameUtils, type Card, type FieldZone } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";

/** Whether the card can be shown: never a hidden one (id 0) or one without data. */
export function canOpenCardDetail(card: Pick<Card, "id" | "name"> | null | undefined): card is Card {
  return !!card && !!card.id && card.id !== HIDDEN_CARD_ID && !!card.name?.trim();
}

/** Where a card is read from, when the card itself does not say it (a duel log row is about the past). */
export interface ReadableCardPlace {
  /** The side it is on; else the zone's, else the card's owner's. */
  player?: number;
  /** Its position there; else the card's now. */
  position?: string;
  /** The event itself showed the card to everyone (an activation). */
  revealed?: boolean;
}

/** The slots on the field: where a challenge's mark on a face-down card counts. */
const FIELD_SLOTS = new Set(["M", "S", "EMZ", "F"]);

/**
 * What a challenge says about this card while its face is down (Card.known): true, everyone may
 * read it on the field; false, nobody may, on the field or in the hand, not even where the duel or
 * replay shows all cards. Undefined: the usual rules.
 */
export function challengeMark(card: Pick<Card, "position"> & { known?: boolean }, zone: string | undefined, position: string | undefined = card.position): boolean | undefined {
  if (card.known === undefined || !zone) return undefined;
  if (zone === "H") return card.known ? undefined : false;
  if (position?.includes("faceup")) return undefined;
  return FIELD_SLOTS.has(zone) || !card.known ? card.known : undefined;
}

type FieldsSeen = { fields: readonly ({ settings?: { showCards?: boolean } } | undefined)[] };

/**
 * Whether this viewer may read the card in this zone: the one place that decides it, for a touch
 * hold, a mouse hold, R and a menu's first row, whatever data the client holds about the card.
 * The Graveyard and Xyz materials are public; a hand and a Deck are their side's; anywhere else
 * (field, banished, Extra Deck) a face-up card is public and a face-down one its side's. A side is
 * seen by its player, and by everyone where the duel or replay shows all cards (settings.showCards).
 * A challenge can say otherwise for a face-down card: challengeMark.
 */
export function mayReadCard(duel: FieldsSeen, card: Card | null | undefined, zone: string, place: ReadableCardPlace = {}): card is Card {
  if (!canOpenCardDetail(card)) return false;
  if (place.revealed) return true;
  const at = YGOGameUtils.getZoneData(zone as FieldZone);
  if (at?.zone === "GY" || at?.zone === "ORU") return true;
  const position = place.position ?? card.position;
  if (at?.zone && at.zone !== "H" && at.zone !== "D" && position?.includes("faceup")) return true;
  const mark = challengeMark(card, at?.zone, position);
  if (mark !== undefined) return mark;
  // A bare pile zone ("B", "ED") may name no side: its owner's then.
  const named = zone.includes("-") || zone.endsWith("2") ? at?.player : undefined;
  return !!duel.fields[place.player ?? named ?? card.originalOwner]?.settings?.showCards;
}

/** Opens the big card with its text (a touch hold, R, a card menu's first row). Nothing is told to the opponent. */
export function openCardDetail(duel: Pick<YGODuel, "events">, card: Card | null | undefined): boolean {
  if (!canOpenCardDetail(card)) return false;
  duel.events.dispatch("set-ui-menu", { group: "card-highlight", type: "selected-card-highlight", data: { duel, card } });
  return true;
}
