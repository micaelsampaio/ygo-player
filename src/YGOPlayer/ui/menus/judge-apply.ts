/**
 * "Judge applies the rules automatically" (ygo-socket-server item 89b, bot duels): when the rules
 * engine moved one of your public cards (or the bot's) and the board didn't show it, the Judge
 * makes that move for you, with a line in the duel log. Off: it only says what should happen.
 * On by default (missing = on), guests too.
 *
 * The server keeps it per duel (DuelPreferences.judgeApply, duel:preferences:set). This device
 * remembers an off choice under STORAGE_KEY (nothing is stored while it is on); the website reads
 * the same key for guests when it starts a bot duel. A signed-in player's choice also goes to their
 * account through the host (assist.setJudgeApply). Shown only while the server's reconcile is on.
 */
import { useCallback, useEffect, useState } from "react";
import type { YGODuel } from "../../core/YGODuel";
import { getStorage } from "../../scripts/safe-storage";

export const JUDGE_APPLY_STORAGE_KEY = "ygo-player:judge-apply";

/** The remembered choice: false only when this device stored "off". */
export function storedJudgeApply(storage: Pick<Storage, "getItem"> | undefined = getStorage()): boolean {
  try {
    return storage?.getItem(JUDGE_APPLY_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/** Remembers the choice: "off" stored, on = nothing stored. */
export function storeJudgeApply(on: boolean, storage: Pick<Storage, "setItem" | "removeItem"> | undefined = getStorage()): void {
  try {
    if (on) storage?.removeItem(JUDGE_APPLY_STORAGE_KEY);
    else storage?.setItem(JUDGE_APPLY_STORAGE_KEY, "off");
  } catch {
    // Storage blocked: the choice just isn't remembered.
  }
}

/** The server's value in a duel:preferences event: false only when it says false; undefined when the event has no preferences. */
export function readJudgeApply(data: unknown): boolean | undefined {
  const prefs = (data as { preferences?: unknown } | null)?.preferences;
  if (!prefs || typeof prefs !== "object") return undefined;
  return (prefs as { judgeApply?: unknown }).judgeApply !== false;
}

/** What the setting needs from the duel (a YGODuel satisfies it). */
export interface JudgeApplyDuel {
  ygo?: { options?: unknown } | null;
  serverActions?: { room: { send(event: string, data?: unknown): void } } | null;
  /** The host's hooks: setJudgeApply saves a signed-in player's choice on their account. */
  assist?: { setJudgeApply?(on: boolean): Promise<unknown> | void } | null;
  client?: { type?: unknown } | null;
  config?: { gameMode?: string } | null;
}

/**
 * A player's bot duel on the server whose Judge reconcile is on (the server says so in the duel's
 * options.judgeReconcile, only while its BOT_RECONCILE is on): the only duels that show the setting.
 */
export function isServerBotDuel(duel: JudgeApplyDuel, playerType: unknown): boolean {
  const o = duel.ygo?.options as { botDuel?: unknown; judgeReconcile?: unknown } | null | undefined;
  return !!o?.botDuel && o?.judgeReconcile === true && !!duel.serverActions && duel.client?.type === playerType && duel.config?.gameMode !== "REPLAY";
}

/**
 * The setting for this duel: the remembered one at first, the server's once it answers (it is
 * asked on mount with an empty duel:preferences:set, which changes nothing). `set` tells the
 * server and remembers the choice.
 */
export function useJudgeApply(duel: YGODuel & JudgeApplyDuel, enabled: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(() => storedJudgeApply());
  useEffect(() => {
    if (!enabled) return;
    const onPreferences = (data: unknown) => {
      const value = readJudgeApply(data);
      if (value !== undefined) setOn(value);
    };
    duel.events.on("duel-preferences", onPreferences);
    duel.serverActions?.room.send("duel:preferences:set", {});
    return () => duel.events.off("duel-preferences", onPreferences);
  }, [duel, enabled]);
  const set = useCallback((next: boolean) => {
    setOn(next);
    storeJudgeApply(next);
    duel.serverActions?.room.send("duel:preferences:set", { judgeApply: next });
    // A signed-in player's account keeps it too (the host's PUT /me/preferences; the last change wins).
    void Promise.resolve(duel.assist?.setJudgeApply?.(next)).catch(() => undefined);
  }, [duel]);
  return [on, set];
}
