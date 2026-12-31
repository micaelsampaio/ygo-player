import { challengeMark } from "../../domain/readable-card";
import { useEffect, useState } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { Card, YGOGameUtils } from "ygo-core";
import { pileCardProps } from "../components/pile-menu";
import { summonableExtraDeckCodes } from "./extra-deck-highlight";
import { pileCardPressHandlers, PileViewer } from "./pile-viewer";
import { listImageUrl, onCardImageError } from "../card-image-fallback";

export function ExtraDeck({
  duel,
  player,
  hasAction,
  visible = true,
}: {
  player: number;
  duel: YGODuel;
  visible: boolean;
  hasAction: boolean;
}) {
  const [summonable, setSummonable] = useState<Set<number>>(() => summonableExtraDeckCodes(duel.assistController.options));
  useEffect(() => duel.assistController.subscribe((res) => setSummonable(summonableExtraDeckCodes(res))), [duel]);

  return (
    <PileViewer
      duel={duel}
      player={player}
      pile={duel && player >= 0 ? duel.fields[player].extraDeck : null}
      visible={visible}
      hasAction={hasAction}
      menuEventType="card-extra-deck-menu"
      closeType="extra-deck"
      iconClass="ed"
    >
      {(openCardMenu) => duel.ygo.state.fields[player].extraDeck.map((card: Card, cardIndex: number) => {
        // Assisted Mode: the viewer's own cards the engine lets them Special Summon now.
        const offered = player === duel.perspective.playerIndex && summonable.has(card.id);
        // A challenge's hidden monster that went back here is a card back in a replay too.
        const hidden = challengeMark(duel, card, YGOGameUtils.createZone("ED", player), card.position) === false;
        const name = hidden ? "Face-down card" : card.name;
        return (
          <div key={card.index}>
            <img
              {...pileCardPressHandlers(duel, card, "ED", { player })}
              onClick={(e) => openCardMenu(e, card)}
              {...pileCardProps<HTMLImageElement>((e) => openCardMenu(e, card), name)}
              alt={name}
              onContextMenu={(e) => {
                e.preventDefault();
                const originZone = YGOGameUtils.createZone("ED", player, cardIndex + 1);
                duel.gameActions.targetCard({ card, originZone });
              }}
              crossOrigin="anonymous"
              src={hidden ? duel.cardBackUrl() : listImageUrl(duel, card)}
              onError={onCardImageError(duel, hidden ? null : card)}
              className={offered ? "ygo-card ygo-card-offered" : "ygo-card"}
              title={offered ? `${name}: can be Special Summoned now` : undefined}
            />
          </div>
        );
      })}
    </PileViewer>
  );
}
