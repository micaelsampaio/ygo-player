import type { YGODuel } from "../../core/YGODuel";
import { isEngineRoom } from "../../domain/chain-mode";
import { isDeckHidden } from "../menus/deck-search/deck-search";

/**
 * What a left click on a Deck opens. In a manual duel its menu: there you draw by hand, every turn,
 * and a tap that showed the whole Deck instead left a phone no way to find Draw. Where the engine
 * draws for you (and in replays) the pile opens (item 37), the right click its menu:
 * its list when its order is known ("View Deck"), the server's search for your own Deck when it
 * is hidden ("Search Deck"), else the menu (nothing to open directly). The same rules as the
 * Deck menu's entries (deck-menu.tsx).
 */
export function deckOpenAction(duel: Pick<YGODuel, "ygo" | "serverActions" | "perspective" | "config">, player: number): "view" | "search" | "menu" {
  if (!isEngineRoom(duel.ygo.options) && duel.config.gameMode !== "REPLAY") return "menu";
  const mainDeck = duel.ygo.state.fields[player].mainDeck;
  if (!isDeckHidden(mainDeck)) return "view";
  const canSearch = !!duel.serverActions?.room.id() && duel.perspective.isPlayerPOV(player);
  return canSearch && mainDeck.length > 0 ? "search" : "menu";
}
