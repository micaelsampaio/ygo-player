import { useEffect, useMemo, useState } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { Card, YGOPlayerState } from "ygo-core";
import { ActionUiMenu } from "../../actions/ActionUiMenu";
import { Deck } from "../../../YGOPlayer/game/Deck";
import { YGOGameUtils } from "ygo-core";
import { stopPropagationCallback } from "../../scripts/utils";
import { clickableProps } from "../components/a11y";
import { pileCardProps } from "../components/pile-menu";
import { pileCardPressHandlers } from "./pile-viewer";
import { challengeMark } from "../../domain/readable-card";
import { listImageUrl, onCardImageError } from "../card-image-fallback";
import { DeckDrawButton } from "../components/draw-button/DrawButton";

const NO_CARDS: never[] = [];

/** The search box keeps what was typed; names are compared in lower case. */
export function nameMatchesSearch(name: string, search: string): boolean {
  return name.toLowerCase().includes(search.toLowerCase());
}

/**
 * Records that `player` is looking at their Main Deck (a PlayerStateCommand VIEW_DECK, shown as
 * "(view-deck)" by their HUD, replays included) and returns the cleanup that sets them back to
 * IDLE. The opponent's "Viewing their Deck" pill is separate (player-hud/zone-viewing.ts).
 */
export function recordViewingDeck(duel: Pick<YGODuel, "ygo" | "gameActions">, player: number): () => void {
  const currentState = duel.ygo.getField(player).state;

  duel.gameActions.setPlayerState({
    player,
    currentState,
    state: YGOPlayerState.VIEW_DECK
  });

  return () => {
    duel.gameActions.setPlayerState({
      player,
      currentState: YGOPlayerState.VIEW_DECK,
      state: YGOPlayerState.IDLE
    });
  };
}

export function ViewDeckPopup({
  duel,
  deck,
  visible = true,
}: {
  deck: Deck;
  duel: YGODuel;
  visible: boolean;
}) {
  const player = deck.player;
  const [search, setSearch] = useState("");
  const [typesOfCards, setTypesOfCards] = useState({
    monster: false,
    spell: false,
    trap: false,
  });

  const action = useMemo(() => {
    const action = new ActionUiMenu(duel, { eventType: "card-deck-menu" });
    return action;
  }, [duel]);

  const onCardClick = (e: React.SyntheticEvent, card: Card) => {
    action.eventData = { duel, player: deck.player, deck, card, mouseEvent: e, htmlCardElement: e.currentTarget };
    duel.actionManager.setAction(action);
  };

  // A challenge's hidden card: a card back, without its name, its kind or a menu.
  const isHidden = (card: Card) => challengeMark(duel, card, YGOGameUtils.createZone("D", player), undefined) === false;

  const close = () => {
    duel.events.dispatch("close-ui-menu", { group: "game-popup" });
    // duel.gameActions.shuffleDeck({ player: deck.player })
  };

  useEffect(() => {
    if (visible) {
      const unsubscribe = duel.globalHotKeysManager.on("escPressed", () => {
        close();
      });

      return () => {
        unsubscribe();
      }
    }
  }, [visible]);


  useEffect(() => {
    if (visible) return recordViewingDeck(duel, player);
  }, [visible, player]);

  // Hooks run on every render: the early return for a hidden viewer comes after them.
  const cards = visible ? duel.ygo.state.fields[deck.player].mainDeck : NO_CARDS;

  const cardsToShow = useMemo(() => {
    let searchTypes = Object.values(typesOfCards).some((v) => v);

    const cardsToSearch = cards
      .filter((card) => {
        let showCard = !searchTypes;
        if (isHidden(card)) return showCard && !search;

        if (typesOfCards.monster && YGOGameUtils.isMonster(card))
          showCard = true;
        if (typesOfCards.spell && YGOGameUtils.isSpell(card)) showCard = true;
        if (typesOfCards.trap && YGOGameUtils.isTrap(card)) showCard = true;

        if (!showCard) return false;

        return nameMatchesSearch(card.name, search);
      })

    cardsToSearch.reverse();
    return cardsToSearch;
  }, [search, cards, cards.length, typesOfCards]);

  if (!visible) return null;

  return (
    <div
      className="game-popup"
      onMouseMove={stopPropagationCallback}
      role="presentation"
      onClick={(e) => {
        stopPropagationCallback(e);
        close();
      }}
      onContextMenu={(e) => {
        if (e.currentTarget === e.target) {
          stopPropagationCallback(e);
          close();
        }
      }}
    >
      <div
        className="game-popup-dialog ygo-menu-view-main-deck ygo-main-deck-popup"
        role="presentation"
        onClick={stopPropagationCallback}
      >
        <div className="game-popup-header">
          <div className="game-popup-header-title">View Deck</div>
          <DeckDrawButton duel={duel} player={player} onDrawn={close} />
          <div>
            <button aria-label="Close" className="ygo-close" onClick={close}></button>
          </div>
        </div>
        <div className="game-popup-content-no-scroll ygo-flex ygo-gap-2 ygo-items-center ygo-pt-0">
          <div className="ygo-menu-view-main-deck-search-container">
            <input
              className="ygo-menu-view-main-deck-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a Card..."
            />
          </div>
          <div>
            <CardIcon
              selected={typesOfCards.monster}
              type="monster"
              onClick={() => {
                setTypesOfCards((currentState) => {
                  currentState.monster = !currentState.monster;
                  return { ...currentState };
                });
              }}
            />
          </div>
          <div>
            <CardIcon
              selected={typesOfCards.spell}
              type="spell"
              onClick={() => {
                setTypesOfCards((currentState) => {
                  currentState.spell = !currentState.spell;
                  return { ...currentState };
                });
              }}
            />
          </div>
          <div>
            <CardIcon
              selected={typesOfCards.trap}
              type="trap"
              onClick={() => {
                setTypesOfCards((currentState) => {
                  currentState.trap = !currentState.trap;
                  return { ...currentState };
                });
              }}
            />
          </div>
        </div>
        <div className="game-popup-content">
          <div className="ygo-menu-view-main-deck-cards">
            {cardsToShow.map((card: Card) => isHidden(card)
              ? <img key={card.index} alt="" crossOrigin="anonymous" src={duel.cardBackUrl()} className="ygo-card" />
              : <img
                key={card.index}
                {...pileCardPressHandlers(duel, card, "D", { player })}
                onClick={(e) => onCardClick(e, card)}
                {...pileCardProps<HTMLImageElement>((e) => onCardClick(e, card), card.name)}
                alt={card.name}
                crossOrigin="anonymous"
                src={listImageUrl(duel, card)}
                onError={onCardImageError(duel, card)}
                className="ygo-card"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CardIcon({
  type,
  selected,
  onClick,
}: {
  selected: boolean;
  type: "monster" | "spell" | "trap";
  onClick?: () => void;
}) {
  const className =
    type === "spell"
      ? "ygo-spell"
      : type === "trap"
        ? "ygo-trap"
        : "ygo-monster";
  return (
    <div {...clickableProps(onClick, `${type} cards`)} aria-pressed={selected}>
      <div
        className={`card-icon ygo-cursor-pointer ${className} ${selected ? `` : "not-selected"
          }`}
      ></div>
    </div>
  );
}
