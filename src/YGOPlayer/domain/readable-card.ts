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

type FieldMark = { id: number; zone: string; known?: boolean };
/** The part of the duel that keeps a challenge's marks (options.fieldState, as the duel or replay started). */
type ChallengeMarks = { ygo?: { props?: { options?: { fieldState?: readonly FieldMark[] } } } };
/** A card of the duel, or only its data by id (a log row, a prompt, a command). */
type MarkedCard = Pick<Card, "id"> & { known?: boolean; index?: number };

const NO_MARKS: ReadonlySet<number> = new Set();
const hiddenIds = new WeakMap<object, ReadonlySet<number>>();
/** The cards this challenge keeps hidden, by id: for what knows a card by its id only. */
function hiddenIdsOf(duel: ChallengeMarks): ReadonlySet<number> {
  const start = duel.ygo?.props?.options?.fieldState;
  if (!Array.isArray(start)) return NO_MARKS;
  let ids = hiddenIds.get(start);
  if (!ids) hiddenIds.set(start, ids = new Set(start.filter((c) => c.known === false).map((c) => c.id)));
  return ids;
}

/**
 * What a challenge says about this card while its face is down (Card.known): true, everyone may
 * read it on the field; false, nobody may, on the field, in the hand or in a Deck, not even where
 * the duel or replay shows all cards. Undefined: the usual rules, as for a card player 1 took
 * control of: whoever controls it may read it, until it goes back. A challenge marks cards of
 * player 2 only; card data without a card of its own is matched by id, on that side.
 */
export function challengeMark(duel: ChallengeMarks, card: MarkedCard, zone: string, position: string | undefined): boolean | undefined {
  const at = YGOGameUtils.getZoneData(zone as FieldZone);
  if (!at?.zone || at.player !== 1) return undefined;
  const known = card.known ?? (card.index === undefined && hiddenIdsOf(duel).has(card.id) ? false : undefined);
  if (known === undefined || at.zone === "GY" || at.zone.startsWith("ORU")) return undefined;
  if (at.zone === "H" || at.zone === "D") return known ? undefined : false;
  if (position?.includes("faceup")) return undefined;
  return FIELD_SLOTS.has(at.zone) || !known ? known : undefined;
}

/** Whether this viewer sees the face of a card banished on `player`'s side: a face-down one only its player, and what a challenge hides nobody. */
export function seesBanishedCard(duel: ChallengeMarks & Pick<YGODuel, "perspective">, card: Card, player: number): boolean {
  return (!card.position?.includes("facedown") || duel.perspective.isPlayerPOV(player))
    && challengeMark(duel, card, YGOGameUtils.createZone("B", player), card.position) !== false;
}

/** Whether this duel is a challenge that keeps cards of player 2 hidden. */
export function keepsCardsHidden(duel: ChallengeMarks): boolean {
  return hiddenIdsOf(duel).size > 0;
}

type FieldsSeen = ChallengeMarks & { fields: readonly ({ settings?: { showCards?: boolean } } | undefined)[] };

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
  const mark = challengeMark(duel, card, zone, position);
  if (mark !== undefined) return mark;
  // A bare pile zone ("B", "ED") may name no side: its owner's then.
  const named = zone.includes("-") || zone.endsWith("2") ? at?.player : undefined;
  return !!duel.fields[place.player ?? named ?? card.originalOwner]?.settings?.showCards;
}

/**
 * The card's name for this viewer, or undefined when they may not read the card there. Every text
 * that names a card which may be face-down asks here: titles, menus, log rows, labels, alt texts.
 */
export function cardNameFor(duel: FieldsSeen, card: Card | null | undefined, zone: string, place?: ReadableCardPlace): string | undefined {
  return mayReadCard(duel, card, zone, place) ? card.name : undefined;
}

/** promptAsSeen's isHidden: the engine's reference to a card this challenge keeps hidden (locations and positions are ocgcore's). */
export function hiddenPromptCard(duel: ChallengeMarks) {
  return (ref: { code: number; ctrl: number; loc: number; pos?: number }): boolean => {
    const zone = PROMPT_ZONES.find(([bit]) => ref.loc & bit)?.[1];
    if (!zone || ref.ctrl !== 1 || ref.loc & 0x80) return false;
    return challengeMark(duel, { id: ref.code }, `${zone}2`, (ref.pos ?? 0) & 0x5 ? "faceup" : "facedown") === false;
  };
}
const PROMPT_ZONES: readonly [number, string][] = [[0x02, "H"], [0x04, "M"], [0x08, "S"], [0x01, "D"], [0x20, "B"], [0x40, "ED"]];

/** What a face-down card is called when its name may not be said. */
export const SET_CARD_NAME = "Set card";

/** Opens the big card with its text (a touch hold, R, a card menu's first row). Nothing is told to the opponent. */
export function openCardDetail(duel: Pick<YGODuel, "events">, card: Card | null | undefined): boolean {
  if (!canOpenCardDetail(card)) return false;
  duel.events.dispatch("set-ui-menu", { group: "card-highlight", type: "selected-card-highlight", data: { duel, card } });
  return true;
}
