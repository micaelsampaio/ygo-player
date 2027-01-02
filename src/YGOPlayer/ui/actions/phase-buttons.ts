/**
 * Labels and enabled/disabled state (with the reason) for the phase menu's
 * jump buttons. Phase strings are ygo-core's YGODuelPhase values, kept as
 * plain strings (like ../duel-status.ts) so this stays unit-testable.
 */
import { phaseLabel } from "../duel-status";

export const PHASE_ORDER = ["Draw", "Standby", "Main Phase 1", "Battle", "Main Phase 2", "End"] as const;

export type PhaseName = typeof PHASE_ORDER[number];

const SHORT_LABELS: Record<PhaseName, string> = {
  "Draw": "Draw",
  "Standby": "Standby",
  "Main Phase 1": "Main 1",
  "Battle": "Battle",
  "Main Phase 2": "Main 2",
  "End": "End",
};

export const OTHERS_TURN = "it isn't your turn";

export interface PhaseButtonState {
  label: string;
  /** Tooltip / accessible name, e.g. "Battle Phase – not allowed on turn 1". */
  title: string;
  disabled: boolean;
  active: boolean;
}

function index(phase: string): number {
  return PHASE_ORDER.indexOf(phase as PhaseName);
}

function disabledReason(target: PhaseName, current: string, turn: number, battleOnTurn1: boolean): string | null {
  // A challenge's turn 1 may battle; once in (or past) its Battle Phase, Main 2 is open too.
  const noBattleTurn = turn <= 1 && !battleOnTurn1 && current !== "Battle" && current !== "Main Phase 2";
  const isPast = index(target) < index(current);
  switch (target) {
    case "Draw":
      return isPast ? "already past it" : null;
    case "Standby":
      if (isPast) return "already past it";
      return current !== "Draw" ? "only from the Draw Phase" : null;
    case "Main Phase 1":
      if (isPast) return "already past it";
      return current !== "Standby" ? "only from the Standby Phase" : null;
    case "Battle":
      if (noBattleTurn) return "not allowed on turn 1";
      if (isPast) return "already past it";
      return current !== "Main Phase 1" ? "only from Main Phase 1" : null;
    case "Main Phase 2":
      if (noBattleTurn) return "not allowed on turn 1";
      if (isPast) return "already past it";
      return index(current) < index("Battle") ? "enter the Battle Phase first" : null;
    case "End":
      if (isPast) return "already past it";
      return index(current) < index("Main Phase 1") ? "reach Main Phase 1 first" : null;
  }
}

export function phaseButtonState(target: PhaseName, { currentPhase, turn, transitioning, battleOnTurn1 = false, othersTurn = false }: {
  currentPhase: string;
  turn: number;
  transitioning: boolean;
  /** The rules engine offers the Battle Phase on turn 1 (domain/phase-navigation battleOfferedOnTurn1). */
  battleOnTurn1?: boolean;
  /** Another person's turn: they change its phases (domain/phase-navigation phaseMenuWorks). */
  othersTurn?: boolean;
}): PhaseButtonState {
  const name = phaseLabel(target);
  const active = currentPhase === target;
  const reason = othersTurn ? OTHERS_TURN : transitioning ? "changing phase…" : disabledReason(target, currentPhase, turn, battleOnTurn1);
  return {
    label: SHORT_LABELS[target],
    title: active ? `${name} (current)` : reason ? `${name} – ${reason}` : `Go to ${name}`,
    disabled: reason !== null,
    active,
  };
}
