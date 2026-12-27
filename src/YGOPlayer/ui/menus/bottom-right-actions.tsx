import { useCallback, useEffect, useState } from "react";
import { YGOClientType, type Card } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import { keepFocusOff, stopPropagationCallback } from "../../scripts/utils";
import { RedoButton, UndoButton, useUndo } from "./undo-buttons";
import { ChainStopsButton } from "./chain-stops-button";
import { MobileMenuSheet } from "./mobile-menu-sheet";
import { SurrenderDialog } from "./game-settings/surrender-dialog";
import { canSurrender } from "../duel-status";

/** The duel's round buttons. On a phone one of them, which opens the same things as a sheet in words. */
export function BottomRightActions({ duel, isMobileLayout, menuOpen, setMenuOpen }: {
    duel: YGODuel, isMobileLayout: boolean, menuOpen: boolean, setMenuOpen: (open: boolean) => void
}) {

    const toggleDuelLogs = useCallback((e: React.MouseEvent) => {
        stopPropagationCallback(e);
        duel.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "duel-log" });
    }, [duel]);

    const toggleGameReplayControls = useCallback((e: React.MouseEvent) => {
        stopPropagationCallback(e);
        duel.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "controls-menu" });
    }, [duel]);

    // A click toggle rather than press-and-hold: holding is undiscoverable,
    // impossible to read on touch, and stuck on when the release lands
    // outside the button. The pressed state mirrors the overlay itself, so a
    // middle-mouse hold on the field also shows this button as pressed.
    // fieldStats is only created once the duel finishes loading, which can be
    // after this mounts — re-subscribe when it appears.
    const fieldStats = duel.fieldStats as YGODuel["fieldStats"] | undefined;
    const [statsVisible, setStatsVisible] = useState(() => fieldStats?.isVisible ?? false);
    useEffect(() => {
        if (!fieldStats) return;
        setStatsVisible(fieldStats.isVisible);
        return fieldStats.visibility.subscribe(setStatsVisible);
    }, [fieldStats]);

    const toggleGameStats = useCallback(() => {
        if (!duel.fieldStats) return;
        if (!duel.fieldStats.isVisible) {
            duel.events.dispatch("close-ui-menu", { group: "game-overlay" });
        }
        duel.fieldStats.toggle();
    }, [duel]);

    // Live duels have their own Undo/Redo buttons and game speed in Settings, so the timeline
    // controls (play, pause, step) are only for replays.
    const isReplay = duel.config.gameMode === "REPLAY";

    const undo = useUndo(duel);

    // The phone's menu: the card it offers to read is the last one selected.
    const [card, setCard] = useState<Card | null>(null);
    useEffect(() => {
        const onSelectedCard = ({ card }: { card?: Card | null }) => { if (card) setCard(card); };
        duel.events.on("set-selected-card", onSelectedCard);
        return () => duel.events.off("set-selected-card", onSelectedCard);
    }, [duel]);
    const closeMenu = useCallback(() => setMenuOpen(false), [setMenuOpen]);
    const [surrendering, setSurrendering] = useState(false);
    const answerSurrender = useCallback(() => setSurrendering(false), []);

    if (isMobileLayout) {
        const mayGiveUp = canSurrender({ isPlayerClient: duel.client?.type === YGOClientType.PLAYER, gameMode: duel.config.gameMode });
        return <>
            <div className="game-actions-bottom-right">
                <button type="button" className="ygo-floating-button ygo-red" aria-label="Menu" aria-haspopup="dialog" aria-expanded={menuOpen} title="Menu" onClick={(e) => {
                    stopPropagationCallback(e);
                    duel.clearActions();
                    setMenuOpen(true);
                }}>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ygo-floating-button-icon" aria-hidden="true"><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle cx="5" cy="12" r="1" /></svg>
                </button>
            </div>
            {menuOpen && <MobileMenuSheet duel={duel} close={closeMenu} card={card} undo={undo}
                stats={{ visible: statsVisible, toggle: toggleGameStats }}
                onSurrender={mayGiveUp ? () => setSurrendering(true) : undefined} />}
            <SurrenderDialog duel={duel} visible={surrendering} close={answerSurrender} />
        </>;
    }

    return <>
        <div className="game-actions-bottom-right">
            <RedoButton state={undo} />
            <ChainStopsButton duel={duel} />
            <UndoButton duel={duel} state={undo} />
            {isReplay && <button type="button" className="ygo-floating-button" onMouseDown={keepFocusOff} onClick={toggleGameReplayControls} aria-label="Replay controls" title="Replay controls">
                <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#e3e3e3"><path d="M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z" /></svg>
            </button>}
            <button
                type="button"
                className={`ygo-floating-button${statsVisible ? " ygo-floating-button-active" : ""}`}
                onMouseDown={keepFocusOff}
                onClick={(e) => { stopPropagationCallback(e); toggleGameStats(); }}
                aria-pressed={statsVisible}
                aria-label={statsVisible ? "Hide card counts" : "Show card counts"}
                title={statsVisible ? "Hide card counts" : "Show card counts (hand, deck, GY, banished)"}>
                <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#e3e3e3"><path d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240ZM200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h168q13-36 43.5-58t68.5-22q38 0 68.5 22t43.5 58h168q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm280-590q13 0 21.5-8.5T510-820q0-13-8.5-21.5T480-850q-13 0-21.5 8.5T450-820q0 13 8.5 21.5T480-790ZM200-200v-560 560Z" /></svg>
            </button>
            <button type="button" className="ygo-floating-button" onMouseDown={keepFocusOff} onClick={toggleDuelLogs} aria-label="Duel log" title="Duel log">
                <svg className="ygo-floating-button-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier" strokeWidth="0"></g><g id="SVGRepo_tracerCarrier" stroke-linecap="round" stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"> <path d="M16 4.00195C18.175 4.01406 19.3529 4.11051 20.1213 4.87889C21 5.75757 21 7.17179 21 10.0002V16.0002C21 18.8286 21 20.2429 20.1213 21.1215C19.2426 22.0002 17.8284 22.0002 15 22.0002H9C6.17157 22.0002 4.75736 22.0002 3.87868 21.1215C3 20.2429 3 18.8286 3 16.0002V10.0002C3 7.17179 3 5.75757 3.87868 4.87889C4.64706 4.11051 5.82497 4.01406 8 4.00195" stroke="#fff" strokeWidth="1.5"></path> <path d="M8 14H16" stroke="#fff" strokeWidth="1.5" stroke-linecap="round"></path> <path d="M7 10.5H17" stroke="#FFF" strokeWidth="1.5" stroke-linecap="round"></path> <path d="M9 17.5H15" stroke="#FFF" strokeWidth="1.5" stroke-linecap="round"></path> <path d="M8 3.5C8 2.67157 8.67157 2 9.5 2H14.5C15.3284 2 16 2.67157 16 3.5V4.5C16 5.32843 15.3284 6 14.5 6H9.5C8.67157 6 8 5.32843 8 4.5V3.5Z" stroke="#FFF" strokeWidth="1.5"></path> </g></svg>
            </button>
        </div>
    </>
}
