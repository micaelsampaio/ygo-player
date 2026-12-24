import type { Command } from "ygo-core";

/** One stop of the timeline: a game command, and where it sits in the duel's command list. */
export interface TimelineStep {
  command: Command;
  /** Its index in duel.ygo.commands. */
  index: number;
  /** The turn it belongs to (0: before the first one). */
  turn: number;
}
