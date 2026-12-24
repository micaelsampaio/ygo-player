import { useCallback, useEffect, useState } from "react";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../../core/YGODuel";
import { Chat, NO_UNREAD, type ChatUnread } from "./components/chat";
import { MobileChatButton } from "./components/mobile-chat-button";
import { LOCAL_DECISION_EVENT } from "../../local-deciding";
import { SelectedCardMenu } from "./components/selected-card-menu";
import { stopPropagationCallback } from "../../../scripts/utils";
import { safeGetItem, safeSetItem } from "../../../scripts/safe-storage";
import { PlayerRemoteActionsComponent } from "./components/player-actions";
import { GameTimelineControls } from "./components/timeline-controls";
import { YgoAsideMenu } from "./components/mobile-aside";
import { MobileSelectedCardButton } from "./components/mobile-selected-card-button";
import "./left-menu.css";

enum LEFT_MENUS {
  EMPTY,
  SELECTED_CARD,
  CHAT
}

const COLLAPSED_KEY = "ygo-left-panel-collapsed";

function readCollapsed(): boolean {
  return safeGetItem(COLLAPSED_KEY) === "1";
}

/**
 * A press on the panel, the chat or the round buttons is not one on the card under them. Only stopped:
 * the default stays, or a press would not put the cursor in the chat's field, nor Send send.
 */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const NOT_THE_BOARD = { role: "presentation", onClick: stop, onMouseDown: stop, onMouseUp: stop, onMouseMove: stop } as const;

/** The Card Info section folded away (the chat then takes the panel), remembered in this browser. */
const CARD_INFO_COLLAPSED_KEY = "ygo-card-info-collapsed";

export function LeftMenuPanel({ duel, isMobileLayout, showMenus }: { duel: YGODuel, isMobileLayout: boolean, showMenus: boolean }) {
  const [replayCommands] = useState(duel.config.gameMode === "REPLAY");
  const [openMenu, setOpenMenu] = useState<LEFT_MENUS>(LEFT_MENUS.EMPTY)
  // Desktop only (mobile already has its own aside/floating buttons). The
  // contents stay mounted while collapsed so chat history and the selected
  // card survive a collapse/expand.
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = useCallback((e: React.MouseEvent) => {
    stopPropagationCallback(e);
    setCollapsed((c) => {
      safeSetItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  }, []);

  const [cardInfoCollapsed, setCardInfoCollapsed] = useState(() => safeGetItem(CARD_INFO_COLLAPSED_KEY) === "1");
  const toggleCardInfo = useCallback((e: React.MouseEvent) => {
    stopPropagationCallback(e);
    setCardInfoCollapsed((c) => {
      safeSetItem(CARD_INFO_COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  }, []);

  const toggleSettings = useCallback((e: React.SyntheticEvent) => {
    stopPropagationCallback(e);
    duel.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "settings-menu" });
  }, [duel]);

  // Pass, Thinking and Wait are for the two who play, not for somebody who watches.
  const plays = duel.client?.type === YGOClientType.PLAYER && !duel.ygo.options.viewOpponentCards;
  const hasChat = duel.ygo.options.showChat !== false;
  const chatOpen = openMenu === LEFT_MENUS.CHAT;
  const [unread, setUnread] = useState<ChatUnread>(NO_UNREAD);
  const closeMenu = useCallback(() => setOpenMenu(LEFT_MENUS.EMPTY), []);

  // A question from the duel needs an answer: the phone's chat makes way for it (a half-written
  // message stays). Opened again while the question stands, it lies under it.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    const onDecision = ({ open }: { open: boolean }) => {
      setAsked(open);
      if (open) setOpenMenu((menu) => (menu === LEFT_MENUS.CHAT ? LEFT_MENUS.EMPTY : menu));
    };
    duel.events.on(LOCAL_DECISION_EVENT, onDecision);
    return () => duel.events.off(LOCAL_DECISION_EVENT, onDecision);
  }, [duel]);

  return <>
    {isMobileLayout && <div className="ygo-left-menu-panel-mobile" {...NOT_THE_BOARD}>
      {/* Pass stays reachable while the other floating buttons are folded away. */}
      {plays && <PlayerRemoteActionsComponent duel={duel} compact />}
      {/* The chat too: a message from the other player or the Judge must be seen. */}
      {hasChat && <MobileChatButton unread={unread} open={chatOpen} toggle={() => {
        duel.clearActions();
        setOpenMenu(chatOpen ? LEFT_MENUS.EMPTY : LEFT_MENUS.CHAT);
      }} />}
      {showMenus && <>
      <MobileSelectedCardButton
        duel={duel}
        toggle={() => {

          setOpenMenu(LEFT_MENUS.SELECTED_CARD);
          duel.clearActions();
        }} />

      <button type="button" className="ygo-floating-button" aria-label="Settings" title="Settings" onClick={(e) => {
        stopPropagationCallback(e);
        setOpenMenu(LEFT_MENUS.EMPTY)
        duel.clearActions();
        toggleSettings(e);
      }}>
        <GearIcon size={24} />
      </button>
      </>}
    </div>}


    <div className={`ygo-left-menu-panel ${isMobileLayout && openMenu === LEFT_MENUS.SELECTED_CARD ? "ygo-left-menu-aside-open" : ""} ${isMobileLayout && chatOpen ? (asked ? "ygo-left-menu-chat-under-prompt" : "ygo-left-menu-chat-open") : ""} ${collapsed ? "ygo-left-menu-collapsed" : ""} ${cardInfoCollapsed ? "ygo-card-info-collapsed" : ""}`} {...NOT_THE_BOARD}>
      <button
        className="ygo-left-menu-collapse"
        onClick={toggleCollapsed}
        aria-label={collapsed ? (unread.count > 0 ? "Expand side panel (new messages)" : "Expand side panel") : "Collapse side panel"}
        title={collapsed ? "Expand" : "Collapse"}
      >
        {collapsed ? "»" : "«"}
        {collapsed && unread.count > 0 && <span className="ygo-chat-coach-dot" aria-hidden="true" />}
      </button>

      {/* A heading and two square buttons (Settings, collapse): nothing that looks like a tab. */}
      <div className="ygo-left-top-menus">
        <h2 className="ygo-left-panel-title">
          <button
            type="button"
            className="ygo-left-panel-section-toggle"
            onClick={toggleCardInfo}
            aria-expanded={!cardInfoCollapsed}
            aria-controls="ygo-left-card-info"
            title={cardInfoCollapsed ? "Show the card info" : "Hide the card info (the chat gets the room)"}
          >
            <span aria-hidden="true">{cardInfoCollapsed ? "▸" : "▾"}</span> Card Info
          </button>
        </h2>
        <button type="button" className="ygo-left-panel-icon-button" onClick={toggleSettings} aria-label="Settings" title="Settings (Esc)">
          <GearIcon size={18} />
        </button>
      </div>

      <div className="ygo-left-menu-card-container" id="ygo-left-card-info">
        <YgoAsideMenu
          isMobile={isMobileLayout}
          visible={openMenu === LEFT_MENUS.SELECTED_CARD}
          close={closeMenu}
        >
          <SelectedCardMenu
            duel={duel}
          />
        </YgoAsideMenu>
      </div>

      {plays && !isMobileLayout && <PlayerRemoteActionsComponent duel={duel} />}

      <Chat
        duel={duel}
        onScreen={!collapsed}
        onUnread={setUnread}
        sheet={isMobileLayout ? {
          open: chatOpen,
          onClose: closeMenu,
          actions: plays ? <PlayerRemoteActionsComponent duel={duel} talkOnly /> : null,
        } : undefined}
      />

      {replayCommands && <div className="ygo-left-menu-item-container">
        <GameTimelineControls duel={duel} />
      </div>}

    </div>

  </>
}

function GearIcon({ size }: { size: number }) {
  return <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" /><circle cx="12" cy="12" r="3" /></svg>;
}
