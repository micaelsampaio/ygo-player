import { YGODuelPhase } from "ygo-core";
import { getStorage, safeGetItem, safeSetItem } from "../scripts/safe-storage";
import type { Section, OptionRow } from "./assist-sections";
import { phaseLabel } from "./duel-status";

/**
 * The "Your turn" hint banner above the hand (ui/menus/turn-hint-banner.tsx) and the auto-advance
 * of the human's Draw / Standby Phase: the pure rules. Prod bot duels (2026-11): most guests who
 * quit had made no move, stuck in their own Draw Phase or on the bot's first chain window.
 */

/** What the banner says and the one move its button makes. */
export interface TurnHint {
  /** Which situation: the key for "goes away on the first command / phase change". */
  kind: "draw" | "main" | "chain";
  text: string;
  /** The action button's label: the Next Phase row's, "End Turn" or "Don't respond". */
  actionLabel: string;
  /** next-phase: choose the Next Phase row. end-turn: the phase menu's End Turn. pass: the Pass row. */
  action: "next-phase" | "end-turn" | "pass";
}

export interface TurnHintInput {
  /** The board's phase (YGODuelPhase: "Draw", "Standby", "Main Phase 1"…). */
  phase: string;
  /** The panel's query: "idle", "chain", "prompt", "battle"… (undefined: nothing offered). */
  pending: string | undefined;
  isLocalTurn: boolean;
  /** A prompt (an effect's choice) is open: the banner never covers one. */
  hasPrompt: boolean;
  /** The Next Phase row's label ("Standby Phase", "Main Phase 1"), if any. */
  nextPhaseLabel: string | null;
  /** The chain window can be passed (it has a Pass row). */
  canPass: boolean;
  /** The Pass row's label ("Continue" on an open window, "Don't respond" on a chain), if any. */
  passLabel?: string | null;
  /** Links on the chain in a chain window (0: an open window, nothing to answer). */
  chainLength?: number;
  /** The card the opponent just played, only when it is public (publicChainTopName); else null. */
  playedName: string | null;
  botDuel: boolean;
  /** A finger, no keyboard: Space isn't named. */
  touch?: boolean;
  /** A challenge that fails when the turn ends: the banner never offers End Turn there. */
  endTurnFails?: boolean;
}

export const DONT_RESPOND = "Don't respond";
export const END_TURN = "End Turn";

/** What a response window lets you do, for a player still shown the hints: said in the question itself. */
export const CHAIN_HINT = `You can answer with a card, or tap ${DONT_RESPOND} to let it continue.`;

/** The banner's copy for this moment, or null where it has nothing to say. */
export function turnHintFor(i: TurnHintInput): TurnHint | null {
  if (i.hasPrompt) return null;
  if (!i.isLocalTurn) {
    if (i.pending !== "chain" || !i.canPass) return null;
    const who = i.botDuel ? "The bot" : "Your opponent";
    const lead = i.playedName ? `${who} played ${i.playedName}.` : `${who} is waiting on you.`;
    return { kind: "chain", text: `${lead} ${CHAIN_HINT}`, actionLabel: DONT_RESPOND, action: "pass" };
  }
  const drawOrStandby = i.phase === YGODuelPhase.Draw || i.phase === YGODuelPhase.Standby;
  // Your Draw / Standby Phase with a card you could activate: the engine holds an open window
  // there, and passing it ("Continue") moves on.
  if (drawOrStandby && i.pending === "chain" && i.canPass && !i.chainLength && i.passLabel) {
    return {
      kind: "draw",
      text: `Your turn. Tap ${i.passLabel}${i.touch ? "" : " (or Space)"} to go to your Main Phase.`,
      actionLabel: i.passLabel,
      action: "pass",
    };
  }
  if (i.pending !== "idle") return null;
  if (drawOrStandby && i.nextPhaseLabel) {
    return {
      kind: "draw",
      text: `Your turn. Tap ${i.nextPhaseLabel}${i.touch ? "" : " (or Space)"} to go to your Main Phase.`,
      actionLabel: i.nextPhaseLabel,
      action: "next-phase",
    };
  }
  if (i.phase === YGODuelPhase.Main1 || i.phase === YGODuelPhase.Main2) {
    if (i.endTurnFails) {
      if (i.nextPhaseLabel !== phaseLabel(YGODuelPhase.Battle)) return null;
      return {
        kind: "main",
        text: `Your turn: tap a glowing card to use it, or go to the ${i.nextPhaseLabel} to attack.`,
        actionLabel: i.nextPhaseLabel,
        action: "next-phase",
      };
    }
    return {
      kind: "main",
      text: `Your turn: tap a glowing card in your hand to play it, or ${END_TURN} when you're done.`,
      actionLabel: END_TURN,
      action: "end-turn",
    };
  }
  return null;
}

/**
 * The name of the card on top of the chain, only if it is public: its activation is on the board
 * (a link of the board's chain) or in the duel log (an Activate of that code). A hidden code (0),
 * a card neither shows, or a name the client doesn't know: null, and the banner names nothing.
 */
export function publicChainTopName(
  chain: ReadonlyArray<{ code?: number }> | undefined,
  logs: ReadonlyArray<{ type?: string; id?: number }>,
  nameOf: (code: number) => string | undefined,
  boardChain: ReadonlyArray<{ id?: number }> = [],
): string | null {
  const code = chain?.[chain.length - 1]?.code;
  if (!code || code <= 0) return null;
  const shown = boardChain.some((l) => l?.id === code) || logs.some((l) => l?.type === "Activate" && l.id === code);
  if (!shown) return null;
  return nameOf(code) ?? null;
}

export interface AutoAdvanceInput {
  botDuel: boolean;
  isPlayerClient: boolean;
  isLocalTurn: boolean;
  phase: string;
  pending: string | undefined;
  hasPrompt: boolean;
  /** A move in flight, the board still animating or a query pending. */
  busy: boolean;
  sections: readonly Pick<Section, "title" | "rows">[];
}

/**
 * The human's Draw / Standby Phase passes by itself in a bot duel, but only when Next Phase is the
 * single legal option: an open game state with nothing else to do, no response window, no prompt.
 * Returns the Next Phase row to choose, or null.
 */
export function autoAdvanceRow(i: AutoAdvanceInput): OptionRow | null {
  if (!i.botDuel || !i.isPlayerClient || !i.isLocalTurn || i.busy || i.hasPrompt) return null;
  if (i.pending !== "idle") return null;
  if (i.phase !== YGODuelPhase.Draw && i.phase !== YGODuelPhase.Standby) return null;
  if (i.sections.length !== 1) return null;
  const [only] = i.sections;
  if (only.title !== "Next Phase" || only.rows.length !== 1) return null;
  const row = only.rows[0] as OptionRow;
  return row.commandType === "Duel Phase" ? row : null;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Bot duels this browser finished (any result), for "logged in with 3 or more bot duels". */
export const BOT_DUELS_FINISHED_KEY = "ygo-bot-duels-finished";
/** From this many finished bot duels a logged-in player is not new: no hint, no countdown. */
export const EXPERIENCED_BOT_DUELS = 3;

export function readBotDuelsFinished(storage: StorageLike | null | undefined = getStorage()): number {
  const n = Number(safeGetItem(BOT_DUELS_FINISHED_KEY, storage ?? undefined));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function countBotDuelFinished(storage: StorageLike | null | undefined = getStorage()): number {
  const n = readBotDuelsFinished(storage) + 1;
  safeSetItem(BOT_DUELS_FINISHED_KEY, String(n), storage ?? undefined);
  return n;
}

/**
 * New to bot duels: a guest, or a logged-in player with fewer than 3 finished bot duels (counted
 * in this browser: the API has no per-player bot duel count). New players get the hint banner and
 * the chain window's countdown; the rest keep the duel as it was.
 */
export function isNewToBotDuels({ loggedIn, finished }: { loggedIn: boolean; finished: number }): boolean {
  return !loggedIn || finished < EXPERIENCED_BOT_DUELS;
}

/**
 * Whether this duel shows the banner at all. It needs the engine's options (a bot duel, or an
 * Assisted Mode duel with another player) and the "Your turn hints" setting not off:
 *  - null / unset (the default): never once retired (✕, 6 shown turns, one finished duel), and never
 *    for a logged-in player with 3 or more bot duels;
 *  - true (switched on in the settings, which also restarts the retire count): the experience
 *    rule is skipped, the player asked for it;
 *  - false: never.
 */
export function turnHintsEligible(i: { engineRoom: boolean; setting: boolean | null | undefined; retired: boolean; newToBotDuels: boolean }): boolean {
  if (!i.engineRoom || i.setting === false || i.retired) return false;
  return i.setting === true || i.newToBotDuels;
}

/** A finished duel retires the banner once the player had a turn of their own in it. */
export function finishedDuelRetiresHint({ turn }: { turn: number }): boolean {
  return turn >= 2;
}
