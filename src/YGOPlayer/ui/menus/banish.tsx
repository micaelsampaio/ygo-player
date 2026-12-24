import { challengeMark } from "../../domain/readable-card";
import type { YGODuel } from "../../core/YGODuel";
import { Banish as GameBanish } from "../../../YGOPlayer/game/Banish";
import { Card } from "ygo-core";
import { pileCardProps } from "../components/pile-menu";
import { pileCardPressHandlers, PileViewer } from "./pile-viewer";
import { useOfferedPileCodes } from "./use-offered-pile";
import { LOC_REMOVED } from "../assist-prompt";
import { onCardImageError } from "../card-image-fallback";

export function Banish({
  duel,
  banish,
  visible = true,
  hasAction,
}: {
  duel: YGODuel;
  banish: GameBanish;
  visible: boolean;
  hasAction: boolean;
}) {
  // Assisted Mode: the viewer's own banished cards with something to do now are framed.
  const offered = useOfferedPileCodes(duel, LOC_REMOVED);
  const own = banish.player === duel.perspective.playerIndex;
  return (
    <PileViewer
      duel={duel}
      player={banish.player}
      pile={banish}
      visible={visible}
      hasAction={hasAction}
      menuEventType="card-banish-menu"
      closeType="banish"
      iconClass="b"
    >
      {(openCardMenu) => {
        const cards = duel.ygo.state.fields[banish.player].banishedZone;
        const isPlayerPOV = duel.perspective.isPlayerPOV(banish.player);
        return cards.map((card: Card) => {
          // A face-down banished card of the opponent's: its back, and no menu.
          const isVisible = (!card.position?.includes("facedown") || isPlayerPOV) && challengeMark(duel, card, banish.player === 1 ? "B2" : "B", card.position) !== false;
          return (
            <div key={card.index}>
              <div
                style={{ position: "relative" }}
                {...pileCardPressHandlers(duel, card, "B", { player: banish.player })}
                onClick={(e) => { if (isVisible) openCardMenu(e, card); }}
                {...(isVisible ? pileCardProps<HTMLDivElement>((e) => openCardMenu(e, card), card.name) : {})}
              >
                <img
                  crossOrigin="anonymous"
                  src={isVisible ? duel.assets.cardImageUrl(card) : duel.cardBackUrl()}
                  onError={onCardImageError(duel, isVisible ? card : null)}
                  className={own && isVisible && offered.has(card.id) ? "ygo-card ygo-card-offered" : "ygo-card"}
                />
                {isPlayerPOV && card?.position?.includes("facedown") && (
                  <div className="ygo-card-banish-fd-icon"></div>
                )}
              </div>
            </div>
          );
        });
      }}
    </PileViewer>
  );
}
