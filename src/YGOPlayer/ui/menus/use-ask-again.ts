import { useEffect, useState } from "react";
import { useOpponentDecidingSignal } from "../local-deciding";

/** How often a player with nothing on offer asks the server again for a question it may hold for them. */
export const ASK_AGAIN_MS = 5000;

type AskingDuel = Parameters<typeof useOpponentDecidingSignal>[0] & {
  commands?: { isBusy?: () => boolean };
  assistController: { inFlight: number; refresh(): unknown };
};

/**
 * A duel between two people: the opponent's answer ("Don't respond") can hand the next decision to
 * this player with nothing on the board that says so, and the panel stayed on "Resolving…" for good
 * while the server waited for them. While `waiting` (the last answer offered nothing), it is asked
 * again as soon as the opponent's own question closes, and every ASK_AGAIN_MS. Returns whether the
 * opponent may be responding: they said so, or nothing came for that long.
 */
export function useAskAgain(duel: AskingDuel, waiting: boolean): boolean {
  const signal = useOpponentDecidingSignal(duel);
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const ask = () => { if (!duel.commands?.isBusy?.() && duel.assistController.inFlight === 0) void duel.assistController.refresh(); };
    if (signal === false) ask();
    const timer = setInterval(() => { setOverdue(true); ask(); }, ASK_AGAIN_MS);
    return () => { clearInterval(timer); setOverdue(false); };
  }, [duel, waiting, signal]);
  return waiting && (signal === true || overdue);
}
