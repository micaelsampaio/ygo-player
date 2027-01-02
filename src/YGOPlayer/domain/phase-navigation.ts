import { YGOClientType, YGODuelPhase, YGO_DUEL_PHASE_ORDER } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import { duelRoomId } from "../core/room-events";
import { isEngineRoom } from "./chain-mode";
import { whenEngineAnswers } from "./engine-reachable";
import { playsBothSides } from "./plays-both-sides";

/** Gap between the phases a manual jump steps through, so each one logs and animates. */
const STEP_MS = 120;

/**
 * The phases a jump from `current` to `target` walks through, in order. Turn 1 and a jump past the
 * Battle Phase skip it; Main 1 → Main 2 without battling is illegal (null).
 */
export function phaseSteps(current: YGODuelPhase, target: YGODuelPhase, turn: number): YGODuelPhase[] | null {
  const currentIndex = YGO_DUEL_PHASE_ORDER.indexOf(current);
  const targetIndex = YGO_DUEL_PHASE_ORDER.indexOf(target);
  const battleIndex = YGO_DUEL_PHASE_ORDER.indexOf(YGODuelPhase.Battle);
  const steps: YGODuelPhase[] = [];
  let idx = currentIndex;
  while (idx < targetIndex) {
    let nextIdx = idx + 1;
    if (YGO_DUEL_PHASE_ORDER[idx] === YGODuelPhase.Main1) {
      if (target === YGODuelPhase.Main2) return null;
      if (turn === 1 || targetIndex > battleIndex) nextIdx = targetIndex;
    }
    const nextPhase = YGO_DUEL_PHASE_ORDER[nextIdx];
    if (!nextPhase) break;
    steps.push(nextPhase);
    idx = nextIdx;
  }
  return steps;
}

/**
 * Whether the rules engine offers the Battle Phase on turn 1, as in a challenge that is won by
 * attacking: `nextPhase` is the engine's own offer, so a normal first turn stays without one.
 */
export function battleOfferedOnTurn1(duel: YGODuel): boolean {
  const { phase, turn } = duel.ygo.state;
  const offered = duel.assistController?.options;
  return turn === 1 && phase === YGODuelPhase.Main1 && !!offered?.available && offered.pending === "idle" && offered.nextPhase === YGODuelPhase.Battle;
}

/** The phase "Next phase" goes to: turn 1 skips the Battle Phase and Main 2, unless the engine offers it. */
export function nextPhaseOf(current: YGODuelPhase, turn: number, battleOnTurn1 = false): YGODuelPhase | undefined {
  let nextIndex = YGO_DUEL_PHASE_ORDER.indexOf(current) + 1;
  if (turn === 1 && !battleOnTurn1 && current === YGODuelPhase.Main1) nextIndex += 2;
  return YGO_DUEL_PHASE_ORDER[nextIndex];
}

/**
 * Go to `target` (back or forward). Assisted duels ask the engine; manual ones step through each
 * phase in between. Resolves once the duel is there, with whether the engine drove it.
 */
function walkToPhase(duel: YGODuel, target: YGODuelPhase): { done: Promise<void>; assisted: boolean } {
  const { phase, turn } = duel.ygo.state;
  if (YGO_DUEL_PHASE_ORDER.indexOf(target) <= YGO_DUEL_PHASE_ORDER.indexOf(phase)) {
    duel.gameActions.setDuelPhase({ phase: target });
    return { done: Promise.resolve(), assisted: false };
  }
  const steps = phaseSteps(phase, target, turn);
  if (!steps || steps.length === 0) return { done: Promise.resolve(), assisted: false };

  const assisted = duel.gameActions.goToPhaseAssisted(steps);
  if (assisted) return { done: assisted, assisted: true };

  // (The turn can end meanwhile: what is left of the jump isn't for the next one.)
  steps.forEach((step, i) => setTimeout(() => { if (duel.ygo.state.turn === turn) duel.gameActions.setDuelPhase({ phase: step }); }, i * STEP_MS));
  return { done: new Promise((resolve) => setTimeout(resolve, steps.length * STEP_MS + 50)), assisted: false };
}

export function goToPhase(duel: YGODuel, target: YGODuelPhase): Promise<void> {
  return whenEngineAnswers(duel, () => goToPhase(duel, target)) ?? walkToPhase(duel, target).done;
}

export function goToNextPhase(duel: YGODuel): void {
  if (whenEngineAnswers(duel, () => goToNextPhase(duel))) return;
  const next = nextPhaseOf(duel.ygo.state.phase, duel.ygo.state.turn, battleOfferedOnTurn1(duel));
  if (next && !duel.gameActions.goToPhaseAssisted([next])) duel.gameActions.setDuelPhase({ phase: next });
}

/** The End Turn on its way, by duel, and the turn it ends. */
const ending = new WeakMap<YGODuel, { turn: number; walk: Promise<void> }>();

/**
 * Walk to the End Phase, then hand the turn over. The engine passes the turn itself in assisted
 * duels; an illegal jump goes nowhere. One press ends one turn, the one it was made in: a second
 * click while the first is on its way adds nothing. (In the next turn it is a press of its own, also
 * while the last one's answer is still to come.)
 */
export function endTurn(duel: YGODuel): Promise<void> {
  const { turn } = duel.ygo.state;
  const running = ending.get(duel);
  if (running?.turn === turn) return running.walk;
  const walk = (whenEngineAnswers(duel, () => walkOutOfTurn(duel, turn)) ?? walkOutOfTurn(duel, turn))
    .finally(() => { if (ending.get(duel)?.walk === walk) ending.delete(duel); });
  ending.set(duel, { turn, walk });
  return walk;
}

function walkOutOfTurn(duel: YGODuel, turn: number): Promise<void> {
  const { phase } = duel.ygo.state;
  if (duel.ygo.state.turn !== turn) return Promise.resolve();
  if (phaseSteps(phase, YGODuelPhase.End, turn) === null) return Promise.resolve();
  // Already in the End Phase with the engine holding the player's window there: pass it through
  // the engine (it hands the turn over), never flip the turn ahead of it.
  if (phase === YGODuelPhase.End) {
    const assisted = duel.gameActions.endTurnAssisted();
    if (assisted) return assisted;
  }
  const walk = walkToPhase(duel, YGODuelPhase.End);
  // Reached the End Phase through the engine: its End Phase window (Always) is passed too, so the
  // turn ends in one go. Stopped earlier (a window to respond to): stays there.
  if (walk.assisted) {
    return walk.done.then(() => {
      if (duel.ygo.state.turn === turn && duel.ygo.state.phase === YGODuelPhase.End) return duel.gameActions.endTurnAssisted() ?? undefined;
    });
  }
  return walk.done.then(() => {
    if (duel.ygo.state.turn !== turn) return;
    duel.gameActions.nextDuelturn();
    duel.gameActions.setDuelPhase({ phase: YGODuelPhase.Draw });
  });
}

/**
 * A duel in a room against another person, each with a side of their own. Not told by
 * options.controlOpponentCards: the server's rooms say it for two people too.
 */
function isAgainstPerson(duel: YGODuel): boolean {
  const options = duel.ygo.options as { solo?: unknown; botDuel?: unknown };
  return !!duelRoomId(options) && !options.solo && !options.botDuel && !playsBothSides(duel);
}

/**
 * Whether this client drives the turn: a player (not a spectator or a replay) on their own turn,
 * or in a solo duel where they play both sides.
 */
export function canDriveTurn(duel: YGODuel): boolean {
  if (duel.client?.type !== YGOClientType.PLAYER || duel.config.gameMode === "REPLAY") return false;
  // An engine duel (the bot) has a real opponent whatever controlOpponentCards says.
  if (duel.ygo.options.controlOpponentCards && !isEngineRoom(duel.ygo.options) && !isAgainstPerson(duel)) return true;
  return duel.ygo.state.turnPlayer === duel.perspective.playerIndex;
}

/**
 * Whether the phase menu changes the phase and ends the turn: where the keys do, and wherever no
 * other person's turn is touched (the bot's turn ended on purpose, both sides of a solo duel, a replay).
 */
export function phaseMenuWorks(duel: YGODuel): boolean {
  return canDriveTurn(duel) || !isAgainstPerson(duel);
}
