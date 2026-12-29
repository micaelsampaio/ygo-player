import { useCallback } from "react";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import { keepFocusOff, stopPropagationCallback } from "../../scripts/utils";
import { timelineAllowed } from "../../core/timeline-allowed";
import { hasUndoneMoves } from "../../core/undone-moves";
import { undoTooltip } from "../duel-status";

export interface UndoState {
  canUndo: boolean;
  /** Something undone can still be redone. */
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

/** Undo and Redo for the duel's buttons and the phone's menu; null in replays, which have their own controls, and for spectators. */
export function useUndo(duel: YGODuel): UndoState | null {
  const undo = useCallback(() => {
    duel.serverActions.controls.previousCommand();
  }, [duel]);

  const redo = useCallback(() => {
    duel.serverActions.controls.nextCommand();
  }, [duel]);

  if (duel.config.gameMode === "REPLAY" || duel.client?.type !== YGOClientType.PLAYER) return null;
  // Between two people with hidden information the server refuses undo (ygo-core item 86e).
  if (!timelineAllowed(duel.ygo.options as Record<string, unknown> | undefined)) return null;
  return { canUndo: duel.ygo.hasPrevCommand(), canRedo: hasUndoneMoves(duel), undo, redo };
}

const press = (action: () => void) => (e: React.MouseEvent) => { stopPropagationCallback(e); action(); };

/**
 * Redo, once something was undone. It goes with the last redo, so it stands at the open end of the
 * row: nothing may slide under a pointer that clicks once more.
 */
export function RedoButton({ state }: { state: UndoState | null }) {
  if (!state?.canRedo) return null;
  return <button type="button" className="ygo-floating-button" onMouseDown={keepFocusOff} onClick={press(state.redo)} title="Redo (→)" aria-label="Redo">
    <svg className="ygo-floating-button-icon ygo-undo-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>
  </button>;
}

/**
 * Undo, as a floating button beside the others. Phases and the end of the turn stay on the
 * field's phase marker (N and E on a keyboard).
 */
export function UndoButton({ duel, state }: { duel: YGODuel; state: UndoState | null }) {
  if (!state) return null;
  return <button type="button" className="ygo-floating-button" onMouseDown={keepFocusOff} onClick={press(state.undo)} disabled={!state.canUndo} title={undoTooltip(duel.ygo.options) ?? "Undo (←)"} aria-label="Undo">
    <svg className="ygo-floating-button-icon ygo-undo-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
  </button>;
}
