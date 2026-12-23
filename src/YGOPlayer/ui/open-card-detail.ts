/**
 * Opens the card detail dialog (menus/select-card-highligh-menu.tsx) for an activation: from the
 * activation banner or a duel log activation row (item 59), the activated effect underlined.
 * The same dialog as a long-press; it sits over the board and the Assisted Mode panel, which
 * stays as it was underneath (closing it returns to the prompt).
 */
import type { Card } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import type { TextRange } from "../domain/activated-effect";
import { canOpenCardDetail } from "../domain/readable-card";

export { canOpenCardDetail };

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
