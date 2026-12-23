import { useCallback, useEffect, useState } from "react";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../../core/YGODuel";
import { isEngineRoom } from "../../../domain/chain-mode";
import { playsBothSides } from "../../../domain/plays-both-sides";
import { LOCAL_DECISION_EVENT } from "../../local-deciding";
import {
  FIRST_DUEL_TIPS,
  dismissFirstDuelTips,
  duelTipsKind,
  hasDismissedFirstDuelTips,
  readFirstTimerForTips,
  shouldOfferFirstDuelTips,
  tipBody,
} from "./first-duel-tips-storage";
import { nextPuzzleView, readPuzzleView } from "../../puzzle/puzzle-state";
import { isTouchPrimary } from "../../../scripts/touch";
import "./style.css";

const stopPointer = (e: React.SyntheticEvent) => e.stopPropagation();

/** True while the "Your turn" hint banner is up: the tips wait until it is gone. */
function useTurnHintShowing(duel: YGODuel): boolean {
  const [showing, setShowing] = useState(() => !!duel.turnHintShowing);
  useEffect(() => {
    const onHint = (payload: { showing: boolean }) => setShowing(!!payload?.showing);
    setShowing(!!duel.turnHintShowing);
    duel.events.on("turn-hint", onHint);
    return () => duel.events.off("turn-hint", onHint);
  }, [duel]);
  return showing;
}

/** True while the engine asks this player something (a zone, a target, a response): ui/local-deciding.ts. */
function useDecisionOpen(duel: YGODuel): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onDecision = (payload: { open: boolean }) => setOpen(!!payload?.open);
    duel.events.on(LOCAL_DECISION_EVENT, onDecision);
    return () => duel.events.off(LOCAL_DECISION_EVENT, onDecision);
  }, [duel]);
  return open;
}

/** True once a challenge is Solved or Failed: its result has the board, there is no move left to learn. */
function usePuzzleDecided(duel: YGODuel): boolean {
  const [view, setView] = useState(() => readPuzzleView((duel.ygo?.options as { puzzle?: unknown } | undefined)?.puzzle));
  useEffect(() => {
    const onState = (data: unknown) => setView((current) => nextPuzzleView(current, data));
    duel.events.on("puzzle-state", onState);
    return () => duel.events.off("puzzle-state", onState);
  }, [duel]);
  return !!view && view.status !== "playing";
}

/** Short dismissible walkthrough for this kind of duel, for first-timers only (the banner's rule,
 * readFirstTimerForTips), until the viewer closes it once; while the "Your turn" hint banner is up,
 * it waits until the banner is gone. It never lies over a choice: it steps aside while the engine
 * asks something or a menu or a selection is open (`boardTaken`), and for a challenge's result. */
export function FirstDuelTips({ duel, boardTaken = false }: { duel: YGODuel; boardTaken?: boolean }) {
  const [kind] = useState(() => duelTipsKind({
    engineRoom: isEngineRoom(duel.ygo.options),
    controlsBothSides: playsBothSides(duel),
  }));
  const tips = FIRST_DUEL_TIPS[kind];
  const [open, setOpen] = useState(() => shouldOfferFirstDuelTips({
    isPlayerClient: duel.client?.type === YGOClientType.PLAYER,
    gameMode: duel.config.gameMode,
  }) && !hasDismissedFirstDuelTips(kind) && readFirstTimerForTips({ loggedIn: !!duel.config?.viewer?.loggedIn }));
  const [step, setStep] = useState(0);
  const hintShowing = useTurnHintShowing(duel);
  const decisionOpen = useDecisionOpen(duel);
  const puzzleDecided = usePuzzleDecided(duel);

  const close = useCallback(() => {
    dismissFirstDuelTips(kind);
    setOpen(false);
  }, [kind]);

  if (!open || hintShowing || decisionOpen || boardTaken || puzzleDecided) return null;

  const tip = tips[step];
  const isLast = step === tips.length - 1;

  return <div
    className="ygo-first-duel-tips"
    role="region"
    aria-label="Duel tips"
    onMouseDown={stopPointer}
    onMouseUp={stopPointer}
    onClick={stopPointer}
    onPointerDown={stopPointer}
  >
    <div className="ygo-first-duel-tips-header">
      <span className="ygo-first-duel-tips-step">Tip {step + 1} of {tips.length}</span>
      <button type="button" className="ygo-first-duel-tips-close" onClick={close} aria-label="Dismiss tips" title="Dismiss tips">✕</button>
    </div>
    <div className="ygo-first-duel-tips-title">{tip.title}</div>
    <p className="ygo-first-duel-tips-body">{tipBody(tip, isTouchPrimary())}</p>
    <div className="ygo-first-duel-tips-actions">
      <button type="button" className="ygo-btn ygo-btn-action ygo-btn-sm" onClick={close}>
        Skip
      </button>
      <div className="ygo-flex ygo-gap-1">
        {step > 0 && <button type="button" className="ygo-btn ygo-btn-action ygo-btn-sm" onClick={() => setStep(s => s - 1)}>
          Back
        </button>}
        <button
          type="button"
          className="ygo-btn ygo-btn-primary ygo-btn-sm"
          onClick={() => isLast ? close() : setStep(s => s + 1)}
        >
          {isLast ? "Got it" : "Next"}
        </button>
      </div>
    </div>
  </div>
}
