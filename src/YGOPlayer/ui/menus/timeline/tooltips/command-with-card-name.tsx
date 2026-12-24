import { memo } from "react";
import { cardNameFor } from "../../../../domain/readable-card";
import type { TimelineCommandProps } from "../types";

export const TooltipCommandWithCardName = memo(function ({
  command,
  duel,
}: TimelineCommandProps) {

  const cardId: number | undefined = command.data.id;
  const cardIds: { id: number }[] | undefined = command.data.ids;
  const card = cardId === undefined ? null : duel.ygo.state.getCardData(cardId);
  // Where the command puts the card, or takes it from: a face-down card is named only to who may read it.
  const { zone, originZone, position, player } = command.data;
  const nameOf = (id: number, at: string | undefined) => {
    const data = duel.ygo.state.getCardData(id);
    return at ? cardNameFor(duel, data, at, { player, position }) : data?.name;
  };
  const showCards = !duel.ygo.options.viewOpponentCards;
  
  if (cardIds) {
    const names = cardIds.map((c) => nameOf(c.id, zone ?? originZone)).filter(Boolean).map((name) => <div>{name}</div>)

    return (
      <div className="command-tooltip">
        <div>
          <div>
            <b>{command.type}</b>
          </div>
          {showCards && <div>{names}</div>}
        </div>
      </div>
    );
  }

  if (!card || !cardId) {
    return <div className="command-tooltip">
      <div>
        <div>
          <b>{command.type}</b>
        </div>
      </div>
    </div>
  }

  return (
    <div className="command-tooltip">
      <div>
        <div>
          <b>{command.type}</b>
        </div>
        {!showCards && <div>{nameOf(cardId, zone ?? originZone)}</div>}
      </div>
    </div>
  );
});
