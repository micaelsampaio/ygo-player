import { useEffect, useMemo, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { YGOGameUtils, type Card, type FieldZoneId } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import { ActionUiMenu } from "../../actions/ActionUiMenu";
import { stopPropagationCallback } from "../../scripts/utils";
import { cardPointerEvent, hasPointerPosition } from "../components/pile-menu";
import { mayReadCard, type ReadableCardPlace } from "../../domain/readable-card";
import { cancelPendingMenu, openMenuAfterTap, pulseElement, quickActionFor, registerTap, runQuickAction } from "../quick-action";

/** The zone the card menu of each pile viewer reads (assist-card-actions.ts). */
const PILE_ZONES: Record<string, string> = { "card-gy-menu": "GY", "card-banish-menu": "B", "card-extra-deck-menu": "ED" };

/** Where the finger went down; past this it scrolls the list and the hold is over. */
let touchStart = { x: 0, y: 0 };
const SCROLL_SLOP_PX = 10;

/**
 * The duel's card press events for a card in a pile list or a log row (long-press preview). A card
 * this viewer may not read is not handed on: null, so no ring and no text.
 */
export function pileCardPressHandlers(duel: YGODuel, shown: Card, zone: string, place?: ReadableCardPlace) {
  const card = mayReadCard(duel, shown, zone, place) ? shown : null;
  const release = (event: TouchEvent) => duel.events.dispatch("on-card-mouse-up", { card, event: cardPointerEvent(event) });
  return {
    onMouseDown: (event: MouseEvent) => duel.events.dispatch("on-card-mouse-down", { card, event: cardPointerEvent(event) }),
    onMouseUp: (event: MouseEvent) => duel.events.dispatch("on-card-mouse-up", { card, event: cardPointerEvent(event) }),
    onTouchStart: (event: TouchEvent) => {
      const at = cardPointerEvent(event);
      touchStart = { x: at.clientX, y: at.clientY };
      duel.events.dispatch("on-card-mouse-down", { card, event: at });
    },
    onTouchMove: (event: TouchEvent) => {
      const at = cardPointerEvent(event);
      if (Math.hypot(at.clientX - touchStart.x, at.clientY - touchStart.y) > SCROLL_SLOP_PX) release(event);
    },
    onTouchEnd: release,
    onTouchCancel: release,
  };
}

export type OpenPileCardMenu = (e: React.SyntheticEvent, card: Card) => void;

/**
 * The right-side overlay that lists a pile (Graveyard, Banished, Extra
 * Deck): close button, zone icon, the card list, and opening a card's menu
 * (`menuEventType`) as the selected card. While mounted it marks `pile` as
 * having its menu open; scrolling it clears a pending card menu. `children`
 * renders the cards, given the function that opens a card's menu.
 */
export function PileViewer({
  duel,
  player,
  pile,
  visible,
  hasAction,
  menuEventType,
  closeType,
  iconClass,
  children,
}: {
  duel: YGODuel;
  player: number;
  /** The game pile object whose `isMenuVisible` tracks this overlay. */
  pile: { isMenuVisible: boolean } | null | undefined;
  visible: boolean;
  hasAction: boolean;
  menuEventType: string;
  /** The overlay's close-ui-menu type ("graveyard", "banish", "extra-deck"). */
  closeType: string;
  /** The zone icon's modifier class ("gy", "b", "ed"). */
  iconClass: string;
  children: (openCardMenu: OpenPileCardMenu) => ReactNode;
}) {
  const action = useMemo(() => {
    const action = new ActionUiMenu(duel, { eventType: menuEventType });
    return action;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel]);

  useEffect(() => {
    if (pile) {
      pile.isMenuVisible = true;
      return () => {
        pile.isMenuVisible = false;
      };
    }
  }, [pile]);

  if (!visible) return null;
  if (!duel.ygo) return null;

  const zone = PILE_ZONES[menuEventType];
  const showCardMenu = (e: React.SyntheticEvent, card: Card, htmlCardElement: EventTarget | null) => {
    action.eventData = {
      duel,
      card,
      mouseEvent: e,
      htmlCardElement,
    };
    duel.actionManager.setAction(action);
    duel.gameActions.setSelectedCard({
      player,
      card,
      zone: zone ? YGOGameUtils.createZone(zone as FieldZoneId, player) : undefined,
    });
  };

  // Assisted Mode: a double-click on your card runs its quick action (ui/quick-action.ts); a single
  // click on a card that has one waits out the double-click window before opening its menu.
  // From the keyboard (no pointer) the menu opens at once.
  const openCardMenu: OpenPileCardMenu = (e, card) => {
    const element = e.currentTarget;
    const pointer = hasPointerPosition(e as unknown as { clientX?: unknown; clientY?: unknown; detail?: unknown });
    if (!zone || !pointer) { showCardMenu(e, card, element); return; }
    const pos = e as unknown as { clientX: number; clientY: number };
    const row = quickActionFor(duel, card, zone, "pile", player);
    if (registerTap(duel, card, pos)) {
      if (row) {
        runQuickAction(duel, row);
        pulseElement(element as Element);
        return;
      }
      cancelPendingMenu(duel);
      showCardMenu(e, card, element);
      return;
    }
    openMenuAfterTap(duel, !!row, () => showCardMenu(e, card, element));
  };

  return (
    <div
      className="float-right-menu ygo-right-menu-grid"
      onMouseMove={stopPropagationCallback}
      role="presentation"
      onClick={stopPropagationCallback}
      onScroll={() => {
        if (hasAction) {
          duel.events.dispatch("clear-ui-action");
        }
      }}
    >
      <button aria-label="Close"
        className="float-right-menu-toggle-btn"
        onClick={() => {
          duel.events.dispatch("close-ui-menu", {
            group: "game-overlay",
            type: closeType,
          });
        }}
      >
        <div className="ygo-close-btn-icon"></div>
      </button>

      <div className="float-right-menu-icon">
        <div className={`ygo-icon-game-zone ygo-icon-game-zone-${iconClass}`}></div>
      </div>

      <div className="float-right-menu-content">
        <div className="float-right-menu-cards">
          {children(openCardMenu)}
        </div>
      </div>
    </div>
  );
}
