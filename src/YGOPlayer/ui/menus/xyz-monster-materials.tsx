import { useMemo } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { ActionUiMenu } from "../../actions/ActionUiMenu";
import { Card, FieldZone } from "ygo-core";
import { stopPropagationCallback } from "../../scripts/utils";
import { pileCardPressHandlers } from "./pile-viewer";
import { onCardImageError } from "../card-image-fallback";

export function XyzMonsterMaterialsMenu({
  duel,
  card,
  zone,
  visible = true,
}: {
  duel: YGODuel;
  card: Card;
  zone: FieldZone;
  visible: boolean;
}) {
  const action = useMemo(() => {
    const action = new ActionUiMenu(duel, { eventType: "card-materials-menu" });
    return action;
  }, [duel]);

  if (!visible) return null;
  if (!duel.ygo) return null;
  if (!card) return null;

  const materials = card.materials;

  return (
    <div
      className="float-right-menu"
      onMouseMove={stopPropagationCallback}
      role="presentation"
      onClick={stopPropagationCallback}
    >
      <div className="float-right-menu-icon">
        <div className="ygo-icon-game-zone ygo-icon-game-zone-oru"></div>
      </div>

      <button aria-label="Close" className="float-right-menu-toggle-btn" onClick={() => {
        duel.events.dispatch("close-ui-menu", { group: "game-overlay", type: "xyz-monster-materials" })
      }}>
        <div className="ygo-close-btn-icon"></div>
      </button>

      {materials.map((material: Card) => (
        <div>
          <img
            {...pileCardPressHandlers(duel, material, "ORU")}
            alt={material.name}
            onClick={(e) => {
              action.eventData = {
                duel,
                card,
                material,
                originZone: zone,
                mouseEvent: e,
                htmlCardElement: e.target,
              };
              duel.actionManager.setAction(action);
            }}
            key={material.index}
            crossOrigin="anonymous"
            src={duel.assets.cardImageUrl(material)}
            onError={onCardImageError(duel, material)}
            className="ygo-card"
          />
        </div>
      ))}
    </div>
  );

  // TODO
}
