import { useCallback, useEffect, useState } from "react";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import { YGOEndGameAction, endGameActionLabel, endGameActionsFor, endGameHeadline } from "../duel-status";
import { endReason } from "../../domain/end-game";
import { AvailableReview, isShowableReview, reviewSourceOf } from "./duel-review/duel-review";
import { DuelReviewPanel } from "./duel-review/duel-review-panel";
import { DuelRating, canRateDuel } from "./duel-rating";

const NO_WINNER = { text: "Duel over", tone: "neutral" } as const;

const stopPointer = (e: React.SyntheticEvent) => e.stopPropagation();

/** Why the duel ended, off the board as it is now (a player may move the timeline afterwards). */
function readEndReason(duel: YGODuel, loser: number, isPlayerClient: boolean): string | null {
  const options = duel.ygo.options as { puzzle?: unknown; botDuel?: unknown } | undefined;
  if (options?.puzzle) return null;
  const fields = [0, 1].map((seat) => duel.ygo.getField(seat));
  return endReason({
    loser,
    names: fields.map((field) => field?.player?.name),
    lifePoints: fields.map((field) => field?.lp),
    localPlayer: isPlayerClient ? (duel.perspective.isPlayer(loser) ? loser : 1 - loser) : undefined,
    rulesCanEnd: !!options?.botDuel,
    surrendered: duel.surrendered,
    deckLeft: fields[loser]?.mainDeck?.length,
    unsure: duel.config.gameMode === "REPLAY",
  });
}

/** `loser` null: the duel ended without a winner. */
export function DuelEndGameOverlay({ duel, loser }: { duel: YGODuel, loser: number | null }) {
  const isPlayerClient = duel.client?.type === YGOClientType.PLAYER && duel.config.gameMode !== "REPLAY";
  const winnerName = loser === null ? undefined : duel.ygo.getField(1 - loser)?.player?.name;
  const { text, tone } = loser === null ? NO_WINNER : endGameHeadline({
    isPlayerClient,
    localPlayerLost: duel.perspective.isPlayer(loser),
    winnerName,
  });

  const [boardReason] = useState(() => loser === null ? null : readEndReason(duel, loser, isPlayerClient));
  // updateEndGame redraws it.
  const [, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => setTick((tick) => tick + 1);
    duel.events.on("render-ui", refresh);
    return () => duel.events.off("render-ui", refresh);
  }, [duel]);
  const { reason = boardReason, score, note, actions, actionLabels } = duel.endGameInfo;

  // Bot duels: the review of the player's own decisions ("Review my plays"),
  // fetched once in the background — the button only appears once there is one.
  const [review, setReview] = useState<AvailableReview | null>(null);
  const [showReview, setShowReview] = useState(false);
  useEffect(() => {
    const source = isPlayerClient ? reviewSourceOf(duel) : null;
    if (!source) return;
    let active = true;
    source.review()
      .then((res) => { if (active && isShowableReview(res)) setReview(res); })
      .catch((error) => duel.logger.swallowed("DuelEndGameOverlay.review", error));
    return () => { active = false; };
  }, [duel, isPlayerClient]);

  const viewLog = useCallback(() => {
    // Same "game-overlay" group, so the log takes this overlay's place.
    duel.events.dispatch("set-ui-menu", { group: "game-overlay", type: "duel-log" });
  }, [duel]);

  const close = useCallback(() => {
    duel.events.dispatch("close-ui-menu", { type: "duel-endgame-overlay" });
  }, [duel]);

  // Next steps are the host's to handle (save dialog, new room, navigation),
  // so they're only forwarded through the web component's "end-game-action".
  const nextSteps = endGameActionsFor({ isPlayerClient, enabled: actions ?? duel.config.endGameActions });
  const runNextStep = useCallback(async (action: YGOEndGameAction) => {
    let replay = null;
    if (action === "save-replay") {
      try {
        // From the server when it holds the hidden information (see YGODuel.getReplayData).
        replay = await duel.getReplayData();
      } catch (error) {
        duel.logger.swallowed("DuelEndGameOverlay.saveReplay", error);
      }
    }
    duel.events.dispatch("end-game-action", { action, loser: loser ?? -1, replay });
  }, [duel, loser]);

  if (showReview && review) {
    return <div
      className="ygo-end-game-overlay"
      role="dialog"
      aria-label="Review of your plays"
      onMouseDown={stopPointer}
      onMouseUp={stopPointer}
      onClick={stopPointer}
    >
      <DuelReviewPanel result={review} onClose={() => setShowReview(false)} />
    </div>;
  }

  return <div
    className="ygo-end-game-overlay"
    role="alertdialog"
    aria-label={text}
    onMouseDown={stopPointer}
    onMouseUp={stopPointer}
    onClick={stopPointer}
  >
    <div className={tone === "win" ? "ygo-winner-text" : tone === "loss" ? "ygo-loser-text" : "ygo-neutral-result-text"}>
      {text}
    </div>
    {(reason || score || note) && <div className="ygo-end-game-why">
      {reason && <p>{reason}</p>}
      {score && <p className="ygo-end-game-score">{score}</p>}
      {note && <p role="status">{note}</p>}
    </div>}
    {canRateDuel(duel, isPlayerClient) && <DuelRating duel={duel} />}
    {nextSteps.length > 0 && <div className="ygo-end-game-actions">
      {nextSteps.map(action => <button
        key={action}
        type="button"
        className={`ygo-btn ${action === "rematch" ? "ygo-btn-success" : "ygo-btn-primary"}`}
        onClick={() => runNextStep(action)}
      >
        {endGameActionLabel(action, { ...duel.config.endGameActionLabels, ...actionLabels })}
      </button>)}
    </div>}
    <div className="ygo-end-game-actions">
      {review && <button type="button" className="ygo-btn ygo-btn-action" onClick={() => setShowReview(true)}>
        Review my plays
      </button>}
      <button type="button" className="ygo-btn ygo-btn-action" onClick={viewLog}>
        View Duel Log
      </button>
      <button type="button" className={`ygo-btn ${nextSteps.length > 0 ? "ygo-btn-action" : "ygo-btn-primary"}`} onClick={close}>
        See the Board
      </button>
    </div>
  </div>
}
