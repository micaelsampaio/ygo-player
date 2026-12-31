import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { Card, FieldZone, FieldZoneId } from "ygo-core";
import { YGOGameUtils } from "ygo-core";
import { CardZoneKV } from "../../types";
import { stopPropagationCallback } from "../../scripts/utils";

import { clickableProps } from "../components/a11y";
import { cardNameFor, SET_CARD_NAME } from "../../domain/readable-card";
import { listImageUrl, onCardImageError } from "../card-image-fallback";
type OnSelectCard = (cards: CardZoneKV[]) => void;

export function SelectCardPopup({
  player,
  duel,
  visible = true,
  filter,
  onSelectCards: onSelectedCardsCb,
}: {
  player: number,
  duel: YGODuel;
  filter: {
    monsters?: boolean;
    field: boolean;
    hand: boolean;
    mainDeck: boolean;
  };
  visible: boolean;
  onSelectCards: OnSelectCard;
}) {
  const [render, setRender] = useState<number>(0);
  const selectedCards = useRef<Map<Card, { card: Card; zone: FieldZone }>>(
    new Map()
  );

  const onSelectCard = (card: Card, zone: FieldZone) => {
    if (selectedCards.current.has(card)) {
      selectedCards.current.delete(card);
    } else {
      selectedCards.current.set(card, { card, zone });
    }

    setRender(Date.now());
  };

  const onSelectCardsCallback = () => {
    const cards = Array.from(selectedCards.current.values());
    onSelectedCardsCb(cards);
  };

  const field = duel.ygo.state.fields[player];
  const nameOf = ({ card, zone }: { card: Card; zone: FieldZone }) => cardNameFor(duel, card, zone);

  const fieldCards = useMemo(() => {
    if (!filter.field) return [];
    const cards: { card: Card; zone: FieldZone }[] = [];

    field.monsterZone.forEach((card, index) => {
      if (!card) return false;

      let showCard = false;

      if (filter.monsters && YGOGameUtils.isMonster(card)) showCard = true;
      if (filter.monsters && YGOGameUtils.isToken(card)) showCard = true;

      if (!showCard) return false;

      cards.push({
        card,
        zone: YGOGameUtils.createZone("M", card.owner, index + 1),
      });
    });

    field.extraMonsterZone.forEach((card, index) => {
      if (!card) return false;

      let showCard = false;

      if (filter.monsters && YGOGameUtils.isMonster(card) && card.owner === player) showCard = true;

      if (!showCard) return false;

      cards.push({
        card,
        zone: YGOGameUtils.createZone("EMZ", card.owner, index + 1),
      });
    });
    return cards;
  }, [field, filter]);

  const handCards = useMemo(() => {
    if (!filter.field) return [];
    const cards: { card: Card; zone: FieldZone }[] = [];

    field.hand.forEach((card, index) => {
      if (!card) return false;

      let showCard = false;

      if (filter.monsters && YGOGameUtils.isMonster(card)) showCard = true;

      if (!showCard) return false;

      cards.push({
        card,
        zone: YGOGameUtils.createZone("H", card.owner, index + 1),
      });
    });
    return cards;
  }, [field, filter]);

  const close = useCallback((e: SyntheticEvent) => {
    stopPropagationCallback(e);
    duel.events.dispatch("close-ui-menu", { group: "game-popup" });
  }, []);

  useEffect(() => {
    if (visible) {
      const unsubscribe = duel.globalHotKeysManager.on("escPressed", () => {
        duel.events.dispatch("close-ui-menu", { group: "game-popup" });
      });

      return () => {
        unsubscribe();
      }
    }
  }, [visible]);  
  
  return (
    <div
      className="game-popup"
      onMouseMove={stopPropagationCallback}
      onContextMenu={(e) => {
        if (e.currentTarget === e.target) {
          close(e);
        }
      }}
      role="presentation"
      onClick={close}
    >
      <div
        className="game-popup-dialog"
        role="presentation"
        onClick={stopPropagationCallback}
      >
        <div className="game-popup-header">
          <div className="game-popup-header-title">Select Card</div>
          <div>
            <button
              className="ygo-btn ygo-btn-action"
              onClick={onSelectCardsCallback}
            >
              Decide
            </button>
          </div>
          <div style={{ marginLeft: "20px" }}>
            <button aria-label="Close" onClick={close} className="ygo-close"></button>
          </div>
        </div>
        <div className="game-popup-content">
          <div>
            {fieldCards.length > 0 && (
              <div>
                <div>
                  <b>Monsters Zone</b>
                </div>
                <div className="ygo-menu-view-main-deck-cards">
                  {fieldCards.map((cardData) => {
                    return (
                      <img
                        key={cardData.card.index}
                        src={nameOf(cardData) ? listImageUrl(duel, cardData.card) : duel.cardBackUrl()}
                        onError={onCardImageError(duel, nameOf(cardData) ? cardData.card : null)}
                        className={`ygo-card ${selectedCards.current.has(cardData.card)
                          ? "selected"
                          : ""
                          }`}
                        {...clickableProps(() =>
                          onSelectCard(cardData.card, cardData.zone)
                        , nameOf(cardData) ?? SET_CARD_NAME)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {handCards.length > 0 && (
              <div>
                <div>
                  <b>Hand</b>
                </div>
                <div className="ygo-menu-view-main-deck-cards">
                  {handCards.map((cardData) => {
                    return (
                      <img
                        key={cardData.card.index}
                        src={nameOf(cardData) ? listImageUrl(duel, cardData.card) : duel.cardBackUrl()}
                        onError={onCardImageError(duel, nameOf(cardData) ? cardData.card : null)}
                        className={`ygo-card ${selectedCards.current.has(cardData.card)
                          ? "selected"
                          : ""
                          }`}
                        {...clickableProps(() =>
                          onSelectCard(cardData.card, cardData.zone)
                        , nameOf(cardData) ?? SET_CARD_NAME)}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
