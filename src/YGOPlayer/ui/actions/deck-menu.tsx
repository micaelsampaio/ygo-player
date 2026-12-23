import { useCallback, useRef, useState } from "react";
import { useAnchoredMenu } from "../components/use-anchored-menu";
import { YGODuel } from "../../core/YGODuel";
import { CardMenu } from "../components/CardMenu";
import { Deck } from "../../game/Deck";
import { isDeckHidden } from "../menus/deck-search/deck-search";

export function DeckMenu({ duel, deck }: { duel: YGODuel, deck: Deck, clearAction: Function, mouseEvent: React.MouseEvent }) {
    const menuRef = useRef<HTMLDivElement>(null);

    const [millCounter, setMilCounter] = useState<number>(1);

    const drawFromDeck = useCallback(() => {
        duel.gameActions.drawFromDeck({ player: deck.player });
    }, [deck]);

    const milFromDeck = useCallback(() => {
        duel.gameActions.milFromDeck({ player: deck.player, numberOfCards: millCounter });
    }, [deck, millCounter]);

    const shuffleDeck = useCallback(() => {
        duel.gameActions.shuffleDeck({ player: deck.player });
    }, [deck]);

    const viewDeck = () => {
        duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "view-main-deck", data: { duel, deck } });
    }

    // "Show my deck while searching": the server lists your deck (never in order).
    const searchDeck = () => {
        duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "deck-search", data: {} });
    }

    useAnchoredMenu(duel, menuRef, () => ({ kind: "object3d", object: deck.gameObject }), [deck]);

    const player = deck.player;
    const mainDeckSize = duel.ygo.state.fields[player].mainDeck.length;
    const field = duel.ygo.state.fields[player];
    const canSearch = !!duel.serverActions?.room.id() && duel.perspective.isPlayerPOV(player);
    // With your deck order hidden, only the server can show what's in it.
    const deckHidden = isDeckHidden(field.mainDeck);

    // Draw first: it is what a turn of a manual duel starts with.
    return <CardMenu menuRef={menuRef}>
        <button className="ygo-card-item" disabled={mainDeckSize === 0} type="button" onClick={drawFromDeck}>Draw</button>
        {!deckHidden && <button className="ygo-card-item" type="button" onClick={viewDeck}>Look through the deck</button>}
        {canSearch && <button className="ygo-card-item" disabled={mainDeckSize === 0} type="button" onClick={searchDeck}>{deckHidden ? "Look through the deck" : "Search the deck"}</button>}
        <button className="ygo-card-item" disabled={field.mainDeck.length === 0} type="button" onClick={shuffleDeck}>Shuffle Deck</button>

        <div className="ygo-flex ygo-gap-2">
            <div className="ygo-flex-grow-1">
                <button className="ygo-card-item" disabled={mainDeckSize === 0} type="button" onClick={milFromDeck}>Mill</button>
            </div>
            <div>
                <button aria-label="Decrease mill count" className="ygo-card-item" disabled={mainDeckSize === 0} type="button" onClick={() => setMilCounter(counter => counter > 0 ? counter - 1 : 0)}>-</button>
            </div>
            <div>
                {millCounter}
            </div>
            <div>
                <button aria-label="Increase mill count" className="ygo-card-item" disabled={mainDeckSize === 0} type="button" onClick={() => setMilCounter(counter => counter + 1)}>+</button>
            </div>
        </div>
    </CardMenu >

}