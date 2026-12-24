import type { Card } from "ygo-core";
import type { TextRange } from "./activated-effect";

/** The "card-activated" duel event (dispatched by the Activate handler, shown by ui/components/activation-banner). */
export interface CardActivatedEvent {
  cardId: number;
  /** Its Activate's commandId: a later "card-activation-updated" for it updates the banner (item 66). */
  commandId?: number;
  name?: string;
  /** The card's frame type ("spell", "trap", "effect", ...). */
  frameType?: string;
  /** The player who activated it. */
  player: number;
  chainLink?: number;
  /** It only placed a Pendulum Monster as a scale: no effect was used. */
  scale?: boolean;
  /** The text of the effect it activated (domain/activated-effect.ts; the whole card text when that can't be told), shown under its name. */
  desc?: string;
  /** The card (a visible one: a hidden card is never sent): the banner opens its card detail on a click (item 59). */
  card?: Card;
  /** Where `desc` is in the card's text, underlined in that detail (domain/activated-effect.ts activatedEffectRanges). */
  highlight?: TextRange[];
}
