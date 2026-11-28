import { useCallback, useEffect, useRef, useState } from "react";
import type { YGODuel } from "../../core/YGODuel";
import {
  FIRST_TURN_NUDGE_MAX_TURNS, countFirstTurnNudgeTurn, dismissFirstTurnNudge, readFirstTurnNudge,
  resetFirstTurnNudge, retireFirstTurnNudge, shouldShowFirstTurnNudge,
} from "../first-turn-nudge";
import {
  countBotDuelFinished, finishedDuelRetiresHint, isNewToBotDuels, readBotDuelsFinished, turnHintsEligible,
  type TurnHint,
} from "../turn-hint";

/** New to bot duels (a guest, or logged in with fewer than 3 finished here), read once per duel. */
export function readNewToBotDuels(duel: Pick<YGODuel, "config">): boolean {
  return isNewToBotDuels({ loggedIn: !!duel.config?.viewer?.loggedIn, finished: readBotDuelsFinished() });
}

/** Whether this duel shows the "Your turn" hint now (the setting, the retire key, the viewer). */
export function readTurnHintsOn(duel: Pick<YGODuel, "config" | "settings">, engineRoom: boolean): boolean {
  return turnHintsEligible({
    engineRoom,
    setting: duel.settings?.getConfigFromPath("turnHints"),
    retired: !shouldShowFirstTurnNudge(readFirstTurnNudge()),
    newToBotDuels: readNewToBotDuels(duel),
  });
}

/** The settings' "Your turn hints" switch: on restarts the retire count, off stops it. */
export function setTurnHints(duel: Pick<YGODuel, "settings">, on: boolean): void {
  if (on) resetFirstTurnNudge();
  duel.settings.setConfigFromPath("turnHints", on);
}

/**
 * The banner's life in a duel: which hint shows (`hint` is this moment's, from turnHintFor), and
 * when it goes away. It hides for the rest of the moment (`momentKey`: turn, phase, window) on
 * the player's first command there, and for good on ✕. It counts the turns it was shown on and
 * retires after FIRST_TURN_NUDGE_MAX_TURNS, or once a duel it was on is finished. A bot duel's
 * end also counts toward "3 bot duels". It tells the duel when it shows (the tips wait for it).
 */
export function useTurnHint(duel: YGODuel, { enabled, botDuel, hint, momentKey, turn }: {
  /** An Assisted Mode duel the panel runs for this player. */
  enabled: boolean;
  botDuel: boolean;
  hint: TurnHint | null;
  momentKey: string;
  turn: number;
}): { shown: TurnHint | null; dismiss(): void; commandSent(): void } {
  const [on, setOn] = useState(() => enabled && readTurnHintsOn(duel, enabled));
  const [hiddenKey, setHiddenKey] = useState<string | null>(null);
  const onRef = useRef(on);
  onRef.current = on;
  const momentRef = useRef(momentKey);
  momentRef.current = momentKey;
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const wasOnRef = useRef(on);
  if (on) wasOnRef.current = true;

  // The settings switch (or another tab's ✕) changes it mid-duel.
  useEffect(() => {
    if (!enabled) return;
    setOn(readTurnHintsOn(duel, enabled));
    const onChange = () => setOn(readTurnHintsOn(duel, enabled));
    duel.settings.events.on("onSettingsChanged", onChange);
    return () => duel.settings.events.off("onSettingsChanged", onChange);
  }, [duel, enabled]);

  // The duel's end: one more bot duel finished, and the hint has done its job.
  useEffect(() => {
    if (!enabled) return;
    let counted = false;
    const onEnd = () => {
      if (counted) return;
      counted = true;
      if (botDuel) countBotDuelFinished();
      if (wasOnRef.current && finishedDuelRetiresHint({ turn: turnRef.current })) retireFirstTurnNudge();
      setOn(false);
    };
    duel.events.on("game-defeat", onEnd);
    return () => duel.events.off("game-defeat", onEnd);
  }, [duel, enabled, botDuel]);

  // A move started from elsewhere (the phase menu, a card menu): the banner goes for this moment.
  useEffect(() => {
    if (!enabled) return;
    const onStart = () => { if (onRef.current) setHiddenKey(momentRef.current); };
    duel.events.on("assist-choice-start", onStart);
    return () => duel.events.off("assist-choice-start", onStart);
  }, [duel, enabled]);

  const shown = on && hint && hiddenKey !== momentKey ? hint : null;

  // Counted once per turn it showed on (it can go and come back within a turn: a move in flight,
  // the window re-checked), and the count applies from the next turn: never mid-turn.
  const shownTurn = shown ? turn : null;
  const countedTurnRef = useRef<number | null>(null);
  const retireAtTurnRef = useRef<number | null>(null);
  useEffect(() => {
    if (shownTurn === null || countedTurnRef.current === shownTurn) return;
    countedTurnRef.current = shownTurn;
    if (countFirstTurnNudgeTurn() >= FIRST_TURN_NUDGE_MAX_TURNS) retireAtTurnRef.current = shownTurn;
  }, [shownTurn]);
  useEffect(() => {
    if (retireAtTurnRef.current !== null && turn > retireAtTurnRef.current) setOn(false);
  }, [turn]);

  const showing = !!shown;
  useEffect(() => {
    if (duel.turnHintShowing === showing) return;
    duel.turnHintShowing = showing;
    duel.events.dispatch("turn-hint", { showing });
  }, [duel, showing]);
  useEffect(() => () => {
    if (!duel.turnHintShowing) return;
    duel.turnHintShowing = false;
    duel.events.dispatch("turn-hint", { showing: false });
  }, [duel]);

  const dismiss = useCallback(() => {
    dismissFirstTurnNudge();
    setOn(false);
  }, []);
  const commandSent = useCallback(() => {
    if (onRef.current) setHiddenKey(momentRef.current);
  }, []);

  return { shown, dismiss, commandSent };
}
