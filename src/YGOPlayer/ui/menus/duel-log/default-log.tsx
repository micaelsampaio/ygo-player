import { YGOCore, YGODuelEvents, YGOGameUtils } from "ygo-core";
import { YGODuel } from "../../../core/YGODuel";
import { DuelLogContainer, DuelLogRow } from "./duel-log-components";
import type { CardPosition, FieldZone } from "ygo-core";
import type { CardMoveLog } from "./log-row-props";
import { pileCardPressHandlers } from "../pile-viewer";
import { memo } from "react";
import { activatedEffectRanges, activatedEffectText } from "../../../domain/activated-effect";
import { canOpenCardDetail, openActivatedCardDetail } from "../../open-card-detail";
import { challengeMark, type ReadableCardPlace } from "../../../domain/readable-card";
import { THINKING_PAUSE_ATTR } from "../../detail-thinking";
import type { YGOPerspective } from "../../../core/YGOPerspective";
import { useDuelPerspective } from "../../duel-perspective";

import { PENDULUM_SUMMON } from "../../../domain/pendulum";
import { clickableProps } from "../../components/a11y";
import { onCardImageError } from "../../card-image-fallback";
const HIDE_CARD_COMMANDS = new Set<CardMoveLog["type"]>([
  "Draw From Deck"
])

const SHOW_CARD_COMMANDS = new Set<CardMoveLog["type"]>([
  "To Hand",
  "To Extra Deck",
  "Destroy",
  "Send To GY",
  "Banish"
])

export const DefaultLogRow = memo(
  function DefaultLogRow({
    log,
    duel,
    ygo,
  }: {
    log: CardMoveLog;
    duel: YGODuel;
    ygo: InstanceType<typeof YGOCore>;
  }) {
    const perspective = useDuelPerspective();
    const card = log.id === undefined ? null : ygo.state.getCardData(log.id);

    if (!card) {
      return <DuelLogRow log={log}>
        <DuelLogContainer>
          {log.type}
        </DuelLogContainer>
      </DuelLogRow>;
    }

    const orginZone = log.originZone || log.zone;
    const zone = log.originZone && log.zone ? log.zone : undefined;
    const originZoneClassName = getZoneData(perspective, orginZone)!;
    const zoneClassName = getZoneData(perspective, zone)!;
    const isFaceDown = SHOW_CARD_COMMANDS.has(log.type) ? false : HIDE_CARD_COMMANDS.has(log.type) ? true : log.position ? !log.position.includes("faceup") : false;
    // A challenge's hidden card that was not turned up: neither its picture nor its name.
    const place = logPlace(log, zone || orginZone);
    const isHidden = isFaceDown || (!place.revealed && challengeMark(duel, card, zone || orginZone || "", place.position) === false);
    const defenseData = isDefenseData(zone || orginZone, log.position);
    // An activation row (a face-up card): a click on it opens the card's detail, the effect underlined.
    const openDetail = log.type === YGODuelEvents.LogType.Activate && !isFaceDown && canOpenCardDetail(card)
      ? () => openActivatedCardDetail(duel, card, activatedEffectRanges(card, log))
      : undefined;

    return (
      <DuelLogRow log={log}>
        <DuelLogContainer>
          <div className="ygo-duel-log-default-row">
            <div className="ygo-text-sm ygo-mb-1 ygo-text-bold">{isHidden ? "" : card.name}</div>
            <div className="ygo-flex ygo-gap-2">
              <div className="ygo-duel-log-card">
                {log.chainLink ? <span className={`ygo-duel-log-chain-badge ygo-player-${perspective.getPlayerCssIndex(log.player)}`} aria-hidden="true">{log.chainLink}</span> : null}
                {
                  isHidden ? <>
                    <img
                      crossOrigin="anonymous"
                      src={duel.cardBackUrl()}
                      style={{ width: "45px", transform: defenseData }}
                    />
                  </> : <>
                    <img
                      {...pileCardPressHandlers(duel, card, zone || orginZone || "", place)}
                      {...clickableProps(() => duel.gameActions.setSelectedCard({ player: log.player, card, zone: zone || orginZone }), card.name)}
                      crossOrigin="anonymous"
                      src={duel.assets.cardImageUrl(card)}
                      onError={onCardImageError(duel, card)}
                      style={{ width: "45px", transform: defenseData }}
                    />
                  </>
                }

              </div>
              <div className="ygo-flex-grow-1">
                <div
                  className={`ygo-text-sm ygo-mb-1 ygo-text-bold ygo-text-center${openDetail ? " ygo-duel-log-open-detail" : ""}`}
                  {...clickableProps(openDetail, openDetail ? `${card.name}: show the card` : undefined)}
                  {...(openDetail ? { [THINKING_PAUSE_ATTR]: "" } : {})}
                >
                  {log.reason === PENDULUM_SUMMON ? PENDULUM_SUMMON : log.type}
                  {log.chainLink ? <span className="ygo-duel-log-chain-link"> · Chain Link {log.chainLink}</span> : null}
                  {log.negatedLink ? <span className="ygo-duel-log-chain-link"> · negates Chain Link {log.negatedLink}</span> : null}
                </div>
                {log.targets?.length ? (
                  <div className="ygo-duel-log-targets ygo-text-sm ygo-mb-1 ygo-text-center">
                    targets {log.targets.map((t) => targetName(t, {
                      viewer: perspective.playerIndex,
                      seesOpponentCards: !!duel.config?.options?.showCards || !!duel.config?.options?.revealOpponentCards,
                      nameOf: (id) => ygo.state.getCardData(id)?.name,
                      isHidden: (target) => challengeMark(duel, target, target.zone ?? "", target.position) === false,
                    })).join(", ")}
                  </div>
                ) : null}
                {log.type === YGODuelEvents.LogType.Activate && !isFaceDown ? <LogEffectText text={activatedEffectText(card, log)} onOpen={openDetail} /> : null}
                <div className="ygo-flex ygo-gap-2">
                  <div>
                    <div className={originZoneClassName}></div>
                  </div>
                  {log.originZone && log.zone && <>
                    <div>
                      <div className={`ygo-icon-game-zone-arrow ygo-player-${perspective.getPlayerCssIndex(log.player)}`}></div>
                    </div>
                    <div>
                      <div className={zoneClassName}></div>
                    </div>
                  </>}
                </div>
              </div>
            </div>
          </div>
        </DuelLogContainer>
      </DuelLogRow>
    );
  }
);

/**
 * Where the row's card can be read: where the move put it, in the position it got there. The card
 * in hand here is only the card's data (no side, no position of its own).
 */
function logPlace(log: CardMoveLog, zone: FieldZone | undefined): ReadableCardPlace {
  const inExtraDeck = !!zone?.startsWith("ED");
  return {
    player: zone ? zoneOwner(zone) : log.player,
    // A row without a position is of a face-up card; into the Extra Deck, of a face-down one.
    position: log.position ?? (inExtraDeck ? "facedown" : "faceup"),
    revealed: log.type === YGODuelEvents.LogType.Activate,
  };
}

/**
 * An activation row's effect text: the effect it activated (domain/activated-effect.ts), up to
 * four lines; a click opens the card's detail with it underlined.
 */
function LogEffectText({ text, onOpen }: { text: string | undefined; onOpen?: () => void }) {
  if (!text) return null;
  return (
    <div
      className={`ygo-duel-log-effect-text ygo-text-sm ygo-mb-1${onOpen ? " ygo-duel-log-open-detail" : ""}`}
      {...(onOpen ? { [THINKING_PAUSE_ATTR]: "" } : {})}
      // The header line above is the row's button; the text is a second way in for the pointer.
      onClick={onOpen}
    >
      {text}
    </div>
  );
}

/**
 * How an activation's row names a target: a face-down card (Nobleman of Crossout's target, a Set
 * Spell/Trap) the viewer can't see is "a Set card", never its name — not even when the client
 * knows it — and a card the server kept hidden (id 0) is never "Unknown Card".
 */
export function targetName(
  target: { id: number; zone?: string; position?: string },
  { viewer, seesOpponentCards, nameOf, isHidden }: {
    viewer: number | undefined; seesOpponentCards: boolean; nameOf: (id: number) => string | undefined;
    /** A challenge keeps this card hidden, also where the opponent's cards show. */
    isHidden?: (target: { id: number; zone?: string; position?: string }) => boolean;
  },
): string {
  const onField = !!target.zone && /^(M|S|EMZ|F)/.test(target.zone);
  const owner = target.zone ? zoneOwner(target.zone) : undefined;
  const faceDown = !!target.position && !target.position.includes("faceup");
  const hidden = target.id === 0 || !!isHidden?.(target) || (faceDown && !seesOpponentCards && owner !== undefined && owner !== viewer);
  if (hidden) return onField ? "a Set card" : "a card";
  return nameOf(target.id) ?? "a card";
}

function zoneOwner(zone: string): number | undefined {
  try {
    return YGOGameUtils.getZoneData(zone as FieldZone).player;
  } catch {
    return undefined;
  }
}

function getZoneData(perspective: YGOPerspective, zone: FieldZone | undefined) {
  if (!zone) return null;

  const zoneData = YGOGameUtils.getZoneData(zone);
  const zoneId = YGOGameUtils.createZone(zoneData.zone, 0, zoneData.zoneIndex).toLowerCase();
  let zoneStr = `ygo-icon-game-zone ygo-player-${perspective.getPlayerCssIndex(zoneData.player)} ygo-icon-game-zone-container`;
  if (zoneData.zone === "ORU" || zoneData.zone === "ORUEMZ") {
    zoneStr += ` ygo-icon-game-zone-oru ygo-icon-game-zone-container-rounded`;
  } else if (zoneData.zone === "M" || zoneData.zone === "S" || zoneData.zone === "EMZ") {
    zoneStr += ` ygo-icon-game-zone-${zoneId}`;
  } else {
    zoneStr += ` ygo-icon-game-zone-${zoneData.zone.toLowerCase()} ygo-icon-game-zone-container-rounded`;
  }

  return zoneStr
}

function isDefenseData(zone: FieldZone | undefined, position: CardPosition | undefined) {

  if (zone?.startsWith("M") || zone?.startsWith("EMZ")) {
    if (position?.includes("defense") || position?.includes("facedown")) {
      return "rotate(-90deg) scale(0.8)"
    }
  }

  return undefined;
}