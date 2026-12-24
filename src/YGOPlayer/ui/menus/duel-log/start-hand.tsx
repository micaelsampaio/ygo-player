import { YGOCore, YGODuelEvents, YGOGameUtils } from "ygo-core";
import { YGODuel } from "../../../core/YGODuel";
import { memo } from "react";
import { DuelLogContainer, DuelLogRow } from "./duel-log-components";
import { pileCardPressHandlers } from "../pile-viewer";
import { challengeMark } from "../../../domain/readable-card";

import { clickableProps } from "../../components/a11y";
import { onCardImageError } from "../../card-image-fallback";
export const StartHandLogRow = memo(function ({
  log,
  duel,
  ygo,
}: {
  log: YGODuelEvents.StartHand | YGODuelEvents.SwapHand;
  duel: YGODuel;
  ygo: InstanceType<typeof YGOCore>;
}) {
  const showCards = duel.fields[log.player].settings.showCards;
  return (
    <DuelLogRow log={log}>
      <DuelLogContainer>
        <div>
          <div className="ygo-text-sm ygo-text-bold">
            {log.type}
          </div>
          <div className="ygo-flex ygo-gap-1" style={{ flexWrap: "wrap" }}>
            {log.cards.map((cardData) => {
              const card = ygo.state.getCardData(cardData.id)!;
              if (!card) return null;

              if (!showCards || challengeMark(duel, card, YGOGameUtils.createZone("H", log.player), undefined) === false) return <div>
                <img
                  crossOrigin="anonymous"
                  src={duel.cardBackUrl()}
                  style={{ width: "40px" }}
                />
              </div>
              return (
                <div>
                  <img
                    {...pileCardPressHandlers(duel, card, "H", { player: log.player })}
                    {...clickableProps(() => duel.gameActions.setSelectedCard({ player: log.player, card }), card.name)}
                    crossOrigin="anonymous"
                    src={duel.assets.cardImageUrl(card)}
                    onError={onCardImageError(duel, card)}
                    style={{ width: "40px" }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </DuelLogContainer>
    </DuelLogRow>
  );
})
