import type { YGODuel } from "../../core/YGODuel";
import { isDeckHidden } from "../menus/deck-search/deck-search";

/**
 * What a left click on a Deck opens (item 37: left click opens the pile, right click its menu):
 * its list when its order is known ("View Deck"), the server's search for your own Deck when it
 * is hidden ("Search Deck"), else the menu (nothing to open directly). The same rules as the
 * Deck menu's entries (deck-menu.tsx).
 */
export function deckOpenAction(duel: Pick<YGODuel, "ygo" | "serverActions" | "perspective">, player: number): "view" | "search" | "menu" {
  const mainDeck = duel.ygo.state.fields[player].mainDeck;
  if (!isDeckHidden(mainDeck)) return "view";
  const canSearch = !!duel.serverActions?.room.id() && duel.perspective.isPlayerPOV(player);
  return canSearch && mainDeck.length > 0 ? "search" : "menu";
}
