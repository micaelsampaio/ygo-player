import { useEffect, useState } from "react";
import { YGOPlayerRemoteActions } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import type { AssistQueryResult } from "../domain/assist-query";
import { isSeatedPlayer } from "./use-duel-turn-state";

/**
 * Bot duels: "Bot is thinking…" while it is the bot's turn and nothing is
 * happening on the board. Driven only by what the client already gets: the
 * turn, the duel log, the board's animations, the Assisted Mode options and
 * the bot's "Thinking" signal (ygo-socket-server bot/duel/botTurnSearch.ts
 * sends it when the strong bot starts planning its turn, and every 10 s
 * while it plans). It names nothing the bot is considering.
 *
 * Shown when, all at once: a bot duel, a seated player, the game on, the
 * bot's turn, no window or choice of the human's open (the bot's turn is
 * paused for them then), no animation playing, and either the bot just gave
 * its Thinking signal or the board has been still for BOT_THINKING_QUIET_MS
 * (longer than the bot's 700 ms pause between its steps, so it doesn't
 * flicker between moves). Any board move hides it again.
 */
export const BOT_THINKING_QUIET_MS = 1500;
export const BOT_THINKING_TEXT = "Bot is thinking…";

export interface BotThinkingInputs {
  botDuel: boolean;
  seated: boolean;
  gameActive: boolean;
  /** The turn player is not this client. */
  botTurn: boolean;
  /** The engine waits on the human: a chain window or a choice (Assisted Mode). */
  humanWindow: boolean;
  /** The board is playing something. */
  busy: boolean;
  /** Since the last board move / turn change / animation end. */
  quietMs: number;
  /** The bot gave its Thinking signal since the last board move. */
  signalled: boolean;
}

export function botThinkingShown(i: BotThinkingInputs): boolean {
  if (!i.botDuel || !i.seated || !i.gameActive || !i.botTurn || i.humanWindow || i.busy) return false;
  return i.signalled || i.quietMs >= BOT_THINKING_QUIET_MS;
}

/**
 * The engine is waiting on the human: an open chain window or an effect's choice, not yet
 * answered. Once the human answered it (`answered`: YGOAssistController.answered) the bot plays
 * on, though the window stays in the options until the next query comes back, which on the
 * bot's turn waits for its search (item 65: Bluff chain stops put a window up at every bot
 * step, so the pill never showed).
 */
export function humanWindowOpen(options: AssistQueryResult | null | undefined, answered = false): boolean {
  return !answered && !!options?.available && (options.pending === "chain" || options.pending === "prompt");
}

/** How often the indicator looks again while a window of the human's is up (to see it answered). */
export const BOT_THINKING_RECHECK_MS = 250;

type ThinkingDuel = Pick<YGODuel, "client" | "config" | "perspective" | "isGameActive"> & {
  ygo: YGODuel["ygo"];
  events: Pick<YGODuel["events"], "on">;
  commands?: { isBusy?: () => boolean };
  assistController?: { options?: AssistQueryResult | null; answered?: boolean };
};

export interface BotThinkingState {
  shown: boolean;
  /** The live region's text: set the first time it shows in a bot turn, so it's announced once per turn. */
  announcement: string;
}

/**
 * Follows the duel's events and calls `onChange` with the indicator's state
 * whenever it changes (see above). Returns the stop function. Nothing is
 * followed outside a bot duel, or for a spectator / replay viewer.
 */
export function watchBotThinking(duel: ThinkingDuel, onChange: (state: BotThinkingState) => void): () => void {
  const botDuel = !!(duel.ygo?.options as { botDuel?: unknown } | undefined)?.botDuel;
  const seated = isSeatedPlayer(duel);
  if (!botDuel || !seated) return () => undefined;
  const abort = new AbortController();
  const { signal } = abort;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastActivity = Date.now();
  let signalled = false;
  let busy = false;
  let windowWasOpen = false;
  let announcedTurn: number | null = null;
  let current: BotThinkingState = { shown: false, announcement: "" };

  const evaluate = () => {
    if (signal.aborted) return;
    if (timer) clearTimeout(timer);
    timer = undefined;
    const s = duel.ygo?.state;
    const me = duel.perspective.playerIndex;
    const humanWindow = humanWindowOpen(duel.assistController?.options, !!duel.assistController?.answered);
    // The human's answer is a move like any other: the quiet time starts from it.
    if (windowWasOpen && !humanWindow) lastActivity = Date.now();
    windowWasOpen = humanWindow;
    const quietMs = Date.now() - lastActivity;
    const inputs: BotThinkingInputs = {
      botDuel, seated,
      gameActive: !!duel.isGameActive,
      botTurn: me >= 0 && typeof s?.turnPlayer === "number" && s.turnPlayer !== me,
      humanWindow,
      busy: busy || !!duel.commands?.isBusy?.(),
      quietMs,
      signalled,
    };
    const shown = botThinkingShown(inputs);
    // Not quiet long enough yet: look again when it will be.
    if (!shown && inputs.gameActive && inputs.botTurn && !inputs.humanWindow && !inputs.busy) {
      timer = setTimeout(evaluate, Math.max(50, BOT_THINKING_QUIET_MS - quietMs));
    } else if (inputs.gameActive && inputs.botTurn && inputs.humanWindow) {
      // Answering it sends no duel event this side: look again until it's answered or replaced.
      timer = setTimeout(evaluate, BOT_THINKING_RECHECK_MS);
    }
    const turn = typeof s?.turn === "number" ? s.turn : -1;
    // Said once per bot turn: set on its first show, emptied when the turn moves on.
    if (shown) announcedTurn = turn;
    const announcement = announcedTurn === turn ? BOT_THINKING_TEXT : "";
    if (current.shown === shown && current.announcement === announcement) return;
    current = { shown, announcement };
    onChange(current);
  };
  const activity = () => {
    lastActivity = Date.now();
    signalled = false;
    evaluate();
  };

  duel.ygo.events.on("new-log", activity, { signal });
  duel.ygo.events.on("set-duel-turn", activity, { signal });
  duel.ygo.events.on("set-duel-phase", evaluate, { signal });
  duel.ygo.events.on("player-remote-action", (data: { action?: unknown; player?: number }) => {
    if (data?.action !== YGOPlayerRemoteActions.Thinking || data.player === duel.perspective.playerIndex) return;
    signalled = true;
    evaluate();
  }, { signal });
  duel.events.on("disable-game-actions", () => { busy = true; evaluate(); }, { signal });
  duel.events.on("commands-process-completed", () => { busy = false; activity(); }, { signal });
  duel.events.on("assist-options", evaluate, { signal });
  duel.events.on("render-ui", evaluate, { signal });
  evaluate();
  return () => {
    abort.abort();
    if (timer) clearTimeout(timer);
  };
}

/** The indicator's state for a component (watchBotThinking). */
export function useBotThinking(duel: ThinkingDuel): BotThinkingState {
  const [state, setState] = useState<BotThinkingState>({ shown: false, announcement: "" });
  useEffect(() => watchBotThinking(duel, setState), [duel]);
  return state;
}
