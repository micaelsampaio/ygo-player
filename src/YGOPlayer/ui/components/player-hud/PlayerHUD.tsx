import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../../../duel-events/utils/battle-fx";
import type { YGODuel } from "../../../core/YGODuel";
import "./style.css";
import { YGODuelEvents, YGOPlayerState } from "ygo-core";
import { ViewDeck } from "./player-states";
import { useDuelTurnState } from "../../use-duel-turn-state";
import { turnStatusText } from "../../duel-status";
import { LifePointsPopover } from "./LifePointsPopover";
import { formatLifePoints, playerInitial } from "./hud-format";
import { useBotThinking } from "../../bot-thinking";
import { StatusPill } from "./BotThinking";
import { LOCAL_DECIDING_TEXT, OPPONENT_NAMING_PILL_TEXT, OPPONENT_NAMING_TEXT, useLocalDeciding, useOpponentDeciding } from "../../local-deciding";
import { useOpponentZoneView } from "./ZoneViewing";
import { zoneViewingLabel, zoneViewingText } from "./zone-viewing";
import { plateClass, plateStyle, usePlatePlacement } from "./use-plate-placement";

enum LifePointsState {
    IDLE,
    INCREASING,
    DECREASING,
}

const PLAYER_STATES = {
    [YGOPlayerState.IDLE]: null,
    [YGOPlayerState.VIEW_DECK]: ViewDeck,
}

export function PlayerHUD({ duel, player, visible }: { duel: YGODuel, player: number, visible: boolean }) {
    const playerPOV = duel.perspective.isPlayerPOV(player) ? 0 : 1;
    const place = usePlatePlacement(duel, playerPOV === 0);
    const field = duel.ygo.getField(player);
    const state = field.state;
    const playerName = field.player.name;
    const { LP, lifePointsState } = usePlayerLp(duel, player);
    const turnState = useDuelTurnState(duel);
    const botThinking = useBotThinking(duel);
    const localDeciding = useLocalDeciding(duel);
    const opponentDeciding = useOpponentDeciding(duel, turnState);
    // PvP: the opponent's open pile viewer, in the same pill (zone-viewing.ts). Seated players only.
    const zoneView = useOpponentZoneView(duel, turnState.isPlayerClient && !!duel.isGameActive);
    const isTurnPlayer = turnState.turnPlayer === player;
    const [gameData] = useState(() => {
        const games = duel.ygo.options.numberOfGames || 1;
        const currentGame = duel.ygo.options.currentGame || 1;
        const wins = duel.ygo.options.gamesResult || [];
        const gamesArray = Array.from(Array(games).keys());
        return {
            games,
            currentGame,
            gamesArray,
            wins
        }
    })

    const [lpEditorOpen, setLpEditorOpen] = useState(false);
    const closeLpEditor = useCallback(() => setLpEditorOpen(false), []);
    const canEditLp = duel.isGameActive;

    const toggleLifePointsEditor = () => {
        if (!duel.isGameActive) return;
        setLpEditorOpen(open => !open);
    }

    const applyLifePoints = (value: string) => {
        setLpEditorOpen(false);
        if (!duel.isGameActive) return;
        duel.gameActions.lifePointsTransaction({ player, value });
    }

    const lpsClass = lifePointsState === LifePointsState.INCREASING
        ? " ygo-lp-increasing"
        : lifePointsState === LifePointsState.DECREASING
            ? " ygo-lp-decreasing" : "";


    if (!visible) return null;
    const isLocalPlayer = playerPOV === 0;
    // Bot duels: in the bot's plate only (the other side's), beside its name: inside the plate, so
    // the options panel docked under the plate never covers it (ui/bot-thinking.ts).
    const showBotThinking = !isLocalPlayer && player !== duel.perspective.playerIndex;
    // Our own plate: "Thinking…" while an engine question waits on us (ui/local-deciding.ts).
    const showLocalDeciding = isLocalPlayer && player === duel.perspective.playerIndex;

    return <div className={`ygo-player-hud ygo-player-${playerPOV}${isTurnPlayer ? " ygo-player-hud-active-turn" : ""}${plateClass(place)}`} style={plateStyle(place)}>
        {gameData.games > 1 && <div className={`ygo-player-hud-game-results ygo-player-${playerPOV}`}>
            {
                gameData.gamesArray.map(gameId => {

                    let className = "";
                    if (gameId < gameData.currentGame - 1) {
                        if (gameData.wins[gameId] === player) {
                            className = "ygo-game-winner";
                        } else {
                            className = "ygo-game-loser";
                        }
                    }
                    return <div key={gameId} className={`ygo-game-result-bullet ${className}`}></div>
                })
            }
        </div>}
        <div className="ygo-player-hud-player-content">
            <div
                className={`ygo-player-hud-turn-chip${isTurnPlayer ? "" : " ygo-player-hud-turn-chip-idle"}`}
                aria-hidden={isTurnPlayer ? undefined : true}
            >
                {isTurnPlayer ? turnStatusText(turnState) : "\u00a0"}
            </div>
            <div className="ygo-player-hud-row">
                <div className="ygo-player-hud-avatar" aria-hidden="true">
                    <div className="ygo-player-hud-avatar-hex">
                        <div className="ygo-player-hud-avatar-inner">{playerInitial(playerName)}</div>
                    </div>
                </div>
                <div className="ygo-player-hud-main">
                    <div className="ygo-player-hud-name-row">
                        <div className="ygo-player-hud-name">
                            {playerName} {state !== YGOPlayerState.IDLE ? `(${state})` : ''}
                        </div>
                        {showBotThinking && (zoneView
                            ? <StatusPill state={{ shown: true, announcement: zoneViewingText(zoneView) }} label={zoneViewingLabel(zoneView)} />
                            : opponentDeciding.shown
                                ? <StatusPill state={opponentDeciding} text={opponentDeciding.announcement === OPPONENT_NAMING_TEXT ? OPPONENT_NAMING_PILL_TEXT : opponentDeciding.announcement} testId="opponent-deciding" />
                                : <StatusPill state={botThinking} />)}
                        {showLocalDeciding && <StatusPill state={localDeciding} text={LOCAL_DECIDING_TEXT} testId="local-deciding" />}
                    </div>
                    <div className="ygo-player-hud-bar"></div>
                    <div className="ygo-player-hud-lp-anchor">
                        <div
                            className={`ygo-player-hud-lp ${lpsClass} ygo-flex ygo-gap-1${canEditLp ? " ygo-player-hud-lp-editable" : ""}`}
                            onClick={toggleLifePointsEditor}
                            role={canEditLp ? "button" : undefined}
                            tabIndex={canEditLp ? 0 : undefined}
                            aria-haspopup={canEditLp ? "dialog" : undefined}
                            aria-expanded={canEditLp ? lpEditorOpen : undefined}
                            aria-label={canEditLp ? `${playerName}: ${LP} LP. Change life points` : undefined}
                            title={canEditLp ? "Change life points" : undefined}
                            onKeyDown={e => {
                                if (canEditLp && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    toggleLifePointsEditor();
                                }
                            }}
                        >
                            <span className="ygo-lp-text">LP</span>
                            <span className={`ygo-lp-value${LP >= 10000 ? " ygo-lp-value-long" : ""}`}>{formatLifePoints(LP)}</span>
                        </div>
                        {lpEditorOpen && canEditLp && <LifePointsPopover
                            playerName={playerName}
                            currentLp={field.lp}
                            onApply={applyLifePoints}
                            onClose={closeLpEditor} />}
                    </div>
                </div>
            </div>
        </div>
    </div>
}

/** How long the LP counter takes to roll to a new value at normal speed. */
const LP_ROLL_MS = 700;

const lpRollReduced = () => prefersReducedMotion();

function usePlayerLp(duel: YGODuel, player: number): { LP: number, lifePointsState: LifePointsState } {
    const field = duel.ygo.getField(player);
    const [lps, setLps] = useState<number>(field.lp);
    const [lifePointsState, setLifePointsState] = useState<LifePointsState>(LifePointsState.IDLE);
    const animationRef = useRef<number | null>(null);
    const currentLpValue = useRef(field.lp);

    const animateLps = (oldLps: number, newLps: number) => {
        if (animationRef.current) {
            cancelAnimationFrame(animationRef.current);
        }
        const state = oldLps > newLps ? LifePointsState.DECREASING : oldLps < newLps ? LifePointsState.INCREASING : LifePointsState.IDLE;
        if (lpRollReduced()) {
            setLps(newLps);
            setLifePointsState(LifePointsState.IDLE);
            animationRef.current = null;
            return;
        }
        // Time-based, eased and at the duel's speed: a big hit rolls fast, then settles on the number.
        const duration = LP_ROLL_MS / Math.max(0.5, duel.core.timeScale || 1);
        const startedAt = performance.now();
        setLifePointsState(state);

        const animate = (now: number) => {
            const k = Math.min(1, (now - startedAt) / duration);
            const eased = 1 - (1 - k) ** 3;
            if (k >= 1) {
                setLps(newLps);
                setLifePointsState(LifePointsState.IDLE);
                animationRef.current = null;
                return;
            }
            setLps(Math.round(oldLps + (newLps - oldLps) * eased));
            animationRef.current = requestAnimationFrame(animate);
        };

        animationRef.current = requestAnimationFrame(animate);
    };

    useEffect(() => {
        const abortController = new AbortController();

        duel.events.on("duel-update-player-life-points", ({ player: playerIndex, previousLifePoints, lifePoints }: YGODuelEvents.LifePoints) => {
            if (playerIndex !== player) return;

            if (previousLifePoints != lifePoints) {
                currentLpValue.current = lifePoints;
                animateLps(previousLifePoints, lifePoints);
            }
        }, { signal: abortController.signal });

        return () => {
            abortController.abort();
        };
    }, []);

    useEffect(() => {
        if (field.lp !== currentLpValue.current) {
            currentLpValue.current = field.lp;
            setLps(field.lp);
            setLifePointsState(LifePointsState.IDLE);

            if (animationRef.current) {
                cancelAnimationFrame(animationRef.current);
            }
        }
    }, [field.lp]);

    return { LP: lps, lifePointsState };
}
