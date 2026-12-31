import type { YGODuel } from "../../core/YGODuel";
import { Card } from "ygo-core";
import { useEffect, useId, useMemo, useRef } from "react";
import { parseSelectedCard } from "./menu-panel/components/selected-card-menu";
import { Modal } from "../components/Modal";
import { AttributeIcon } from "../components/attribute-icon/AttributeIcon";
import { bindEscapeToCancel } from "../components/escape-to-cancel";
import { cardBadge, cardFrameKind, cardNameFontSize, cardTypeStrip } from "./menu-panel/components/card-detail-info";
import { CardDetailStats } from "./menu-panel/components/card-detail-stats";

import { clickableProps } from "../components/a11y";
import "./menu-panel/components/card-detail.css";
import "./card-highlight.css";
import { listImageUrl, onCardImageError } from "../card-image-fallback";
import { splitLineByRanges, type TextRange } from "../../domain/activated-effect";
import { DETAIL_THINKING_EVENT, THINKING_PAUSE_ATTR } from "../detail-thinking";

/**
 * The enlarged card (click the card name / art in the panel, or long-press a card). Opened from
 * the activation banner or a duel log activation row (item 59), `highlight` underlines the effect
 * that was activated (domain/activated-effect.ts activatedEffectRanges).
 */
export function SelectedCardHighlightedMenu({
  duel,
  card,
  visible = true,
  highlight,
  thinking = false,
}: {
  duel: YGODuel;
  card: Card;
  visible: boolean;
  highlight?: TextRange[];
  /** Opened from an activation: the local player is thinking while it's up (ui/detail-thinking.ts). */
  thinking?: boolean;
}) {
  const closeRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const cardData = useMemo(() => parseSelectedCard(card), [card]);
  const open = visible && !!card && !!cardData;

  const closeDialog = () => {
    duel.events.dispatch("close-ui-menu", { group: "card-highlight" });
  }

  // Escape closes the dialog (before the global Escape that opens Settings).
  useEffect(() => {
    if (!open) return;
    return bindEscapeToCancel(document, () => duel.events.dispatch("close-ui-menu", { group: "card-highlight" }));
  }, [open, duel]);

  // The thinking pause (item 59): on while it's open, off when it closes or is replaced.
  useEffect(() => {
    if (!open || !thinking) return;
    duel.events.dispatch(DETAIL_THINKING_EVENT, { open: true });
    return () => duel.events.dispatch(DETAIL_THINKING_EVENT, { open: false });
  }, [open, thinking, duel]);

  // Move focus into the dialog, and give it back to whatever opened it on close.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, [open]);

  if (!open || !cardData) return null;

  const badge = cardBadge(card);
  const frame = cardFrameKind(card);

  return <Modal.Dialog close={closeDialog} visible className="ygo-md-highlight-dialog" labelledBy={nameId} onContextMenu={closeDialog}>
    <div className={`ygo-md-surface ygo-md-highlight ygo-md-frame-${frame}`} {...(thinking ? { [THINKING_PAUSE_ATTR]: "" } : {})}>
      <span className="ygo-md-corners" aria-hidden="true" />

      <div className="ygo-md-highlight-art">
        {/* Card Info's picture stands behind the full one until that has loaded. Keyed: another card never shows the last one's. */}
        <img key={card.images.small_url} src={card.images.small_url} alt={card.name} onError={onCardImageError(duel, card)}
          style={{ backgroundImage: `url("${listImageUrl(duel, card)}")`, backgroundSize: "cover" }} />
      </div>

      <div className="ygo-md-highlight-info">
        <div className="ygo-md-card-header ygo-md-highlight-header">
          <h2 id={nameId} className="ygo-md-card-name" title={card.name} style={{ fontSize: cardNameFontSize(card.name, 28) }}>{card.name}</h2>
          {badge && <AttributeIcon kind={badge.key} className="ygo-md-badge" />}
          <div ref={closeRef} className="ygo-close ygo-md-highlight-close" {...clickableProps(closeDialog, "Close")}></div>
        </div>

        <CardDetailStats card={card} subtype={cardData} className="ygo-md-highlight-stats">
          <div className="ygo-md-card-id">#{card.id}</div>
        </CardDetailStats>

        <div className={`ygo-md-type-strip ygo-md-type-strip-${frame}`}>{cardTypeStrip(card)}</div>

        {/* Focusable so keyboard users can scroll long effects. */}
        <div className="ygo-md-card-description ygo-md-highlight-description" tabIndex={0} aria-label="Card text">
          {highlight?.length ? <HighlightedDescription desc={String(card.desc || "")} ranges={highlight} /> : cardData.cardDescription}
        </div>
      </div>
    </div>
  </Modal.Dialog>;
}

/** The card text, a line per row like parseSelectedCard's, the activated effect marked. */
export function HighlightedDescription({ desc, ranges }: { desc: string; ranges: TextRange[] }) {
  let offset = 0;
  return <>{desc.split("\n").map((line, index) => {
    const start = offset;
    offset += line.length + 1;
    return <div key={index}>{splitLineByRanges(line, start, ranges).map((piece, i) => piece.marked
      ? <mark key={i} className="ygo-md-activated-effect">{piece.text}</mark>
      : <span key={i}>{piece.text}</span>)}</div>;
  })}</>;
}
