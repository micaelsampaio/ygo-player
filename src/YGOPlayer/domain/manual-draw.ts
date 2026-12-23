import { YGOClientType, YGODuelEvents, YGODuelPhase } from "ygo-core";
import { isEngineRoom } from "./chain-mode";
import { playsBothSides } from "./plays-both-sides";

/** What the Draw buttons need to know about a duel (a YGODuel satisfies it). */
export interface ManualDrawDuel {
  ygo: {
    options?: unknown;
    state: { turn: number; turnPlayer: number; phase: string; fields: ReadonlyArray<{ mainDeck: ReadonlyArray<unknown> }> };
    duelLog?: { logs?: ReadonlyArray<{ type?: string; player?: number }> };
  };
  client?: { type?: YGOClientType } | null;
  config?: { gameMode?: string } | null;
  perspective: { playerIndex: number };
  fields?: ReadonlyArray<{ settings?: { controlCards?: boolean } }>;
}

/**
 * `player`'s Deck is one this client draws from by hand: a manual duel (the engine draws in the
 * others), a seated player (no spectator, no replay), their own Deck, or either one in solo play.
 */
export function drawsByHand(duel: ManualDrawDuel, player: number): boolean {
  if (isEngineRoom(duel.ygo.options)) return false;
  if (duel.client?.type !== YGOClientType.PLAYER || duel.config?.gameMode === "REPLAY") return false;
  return player === duel.perspective.playerIndex || playsBothSides(duel);
}

/**
 * Who still has this turn's draw to make: the turn player in their Draw Phase, until a card was
 * drawn this turn (undoing it brings the draw back). Null when nobody here has. Not on turn 1:
 * whoever goes first doesn't draw (a format where they do has Draw in the Deck and its menu).
 */
export function drawDue(duel: ManualDrawDuel): number | null {
  const { turn, turnPlayer, phase, fields } = duel.ygo.state;
  if (turn < 2 || phase !== YGODuelPhase.Draw || !drawsByHand(duel, turnPlayer)) return null;
  if (!fields[turnPlayer]?.mainDeck.length) return null;
  const logs = duel.ygo.duelLog?.logs ?? [];
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].type === YGODuelEvents.LogType.DuelTurn) break;
    if (logs[i].type === YGODuelEvents.LogType.DrawCardFromDeck && logs[i].player === turnPlayer) return null;
  }
  return turnPlayer;
}
