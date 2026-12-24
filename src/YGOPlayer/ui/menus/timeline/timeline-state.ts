import { YGOCommandScope, type Command } from "ygo-core";
import type { YGODuel } from "../../../core/YGODuel";
import { mayReadCard } from "../../../domain/readable-card";
import type { TimelineStep } from "./types";

/** The events after which the command index or the command list may have changed. */
const TIMELINE_EVENTS = ["render-ui", "logs-updated", "commands-process-completed"] as const;

/** Calls `onChange` whenever the timeline may have moved; returns the unsubscribe. */
export function subscribeTimeline(duel: Pick<YGODuel, "events">, onChange: () => void): () => void {
  TIMELINE_EVENTS.forEach(event => duel.events.on(event, onChange));
  return () => TIMELINE_EVENTS.forEach(event => duel.events.off(event, onChange));
}

/**
 * What the timeline shows, as one comparable value: the current command
 * index, the command count and the last command (an undo + new command
 * keeps the count).
 */
export function timelineSnapshot(duel: Pick<YGODuel, "ygo">): string {
  const commands = duel.ygo?.commands;
  if (!commands) return "";
  return `${commands.index}:${commands.length}:${commands.at(commands.length - 1)?.commandId ?? -1}`;
}

/** The timeline's stops: the game commands (no chat, no notes of the system), each with its turn. */
export function timelineSteps(commands: { map<T>(fn: (command: Command, index: number) => T): T[] }): TimelineStep[] {
  const steps: TimelineStep[] = [];
  let turn = 0;
  commands.map((command, index) => {
    if (command.scope !== YGOCommandScope.GAME) return;
    if (command.type === "Duel Turn") turn++;
    steps.push({ command, index, turn });
  });
  return steps;
}

/** The stop the duel is at: the last one played (0 before the first). */
export function currentStep(steps: readonly TimelineStep[], commandIndex: number): number {
  let current = 0;
  steps.forEach((step, i) => { if (step.index <= commandIndex) current = i; });
  return current;
}

/** The stop where the turn before (-1) or after (1) the one at `from` starts; the first or last stop when there is none. */
export function turnStep(steps: readonly TimelineStep[], from: number, direction: 1 | -1): number {
  const starts = steps.flatMap((step, i) => (step.command.type === "Duel Turn" ? [i] : []));
  if (direction === 1) return starts.find((i) => i > from) ?? Math.max(steps.length - 1, 0);
  return starts.filter((i) => i < from).pop() ?? 0;
}

/** What a stop is, in words: "Turn 3: Normal Summon Igknight Squire". A card is named only where both hands show, and only to who may read it there. */
export function stepText(duel: Pick<YGODuel, "ygo" | "fields">, step: TimelineStep | undefined): string {
  if (!step) return "";
  const { command, turn } = step;
  const data = command.data as { id?: unknown; phase?: unknown; zone?: string; originZone?: string; position?: string; player?: number } | undefined;
  const found = duel.ygo.options?.viewOpponentCards && typeof data?.id === "number" ? duel.ygo.state.getCardData(data.id) : undefined;
  const place = data?.zone ?? data?.originZone;
  const card = !place || mayReadCard(duel, found, place, { player: data?.player, position: data?.position }) ? found?.name : undefined;
  const what = command.type === "Duel Turn" ? "" : command.type === "Duel Phase" && typeof data?.phase === "string" ? data.phase : [command.type, card].filter(Boolean).join(" ");
  if (!turn) return what || "Start";
  return what ? `Turn ${turn}: ${what}` : `Turn ${turn}`;
}

/** What isLiveDuel needs from a duel (a YGODuel satisfies it). */
export interface TimelineModeDuel {
  config?: { gameMode?: string } | null;
  ygo?: { options?: unknown } | null;
}

/**
 * A live duel: a bot duel, an Assisted Mode duel or a PvP duel (the server
 * hides information in every matchmaking room). There the timeline is only a
 * neutral, non-clickable progress line: a jump in it is an undo (a bot room
 * rebuilds its rules engine to a checkpoint, socket-server botUndo.ts), and red
 * past commands looked like an error bar. Replays, solo duels and
 * collaborative (combo) rooms keep the full timeline (a slider).
 */
export function isLiveDuel(duel: TimelineModeDuel | null | undefined): boolean {
  if (!duel || duel.config?.gameMode === "REPLAY") return false;
  const o = duel.ygo?.options as {
    assistedMode?: unknown; botDuel?: unknown; hiddenInfo?: unknown; hiddenInfoClient?: unknown;
  } | null | undefined;
  return !!(o?.assistedMode || o?.botDuel || o?.hiddenInfo || o?.hiddenInfoClient);
}

/** The share (0..1) of the game commands up to and including the current one. */
export function timelineProgress(commands: {
  index: number;
  map<T>(fn: (command: { scope?: unknown }, index: number) => T): T[];
}): number {
  let total = 0;
  let done = 0;
  commands.map((command, i) => {
    if (command.scope !== YGOCommandScope.GAME) return;
    total++;
    if (i <= commands.index) done++;
  });
  return total ? done / total : 0;
}
