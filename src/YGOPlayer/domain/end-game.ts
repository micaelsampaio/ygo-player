/** Next-step buttons the end-of-duel overlay can offer. The host (ygo101-web)
 * opts in to each one via `endGameActions` and handles the click through the
 * web component's "end-game-action" event — what "rematch" or "the lobby"
 * means depends entirely on how the duel was started. */
export type YGOEndGameAction = "save-replay" | "rematch" | "deck-doctor" | "back-to-lobby";

/** Host wording for some of those buttons, e.g. `{ "back-to-lobby": "Back to Play" }`
 * when the way out is not a lobby. Missing or blank entries keep the default. */
export type YGOEndGameActionLabels = Partial<Record<YGOEndGameAction, string>>;

/**
 * What the host knows of the end and the board does not (YGOPlayerComponent.updateEndGame): a
 * match's score, an opponent who never came back, a rematch the other side asked for. Every field
 * is optional; an `undefined` one goes back to the overlay's own.
 */
export interface YGOEndGameInfo {
  /** Why the duel ended, as a sentence; replaces the reason read off the board (endReason). */
  reason?: string;
  /** The match's score, e.g. "Match score: Ana 1, Rui 1". */
  score?: string;
  /** What happens next, e.g. "Waiting for the next game of the match…". */
  note?: string;
  /** Replaces `endGameActions` (`[]`: no next steps, e.g. between the games of a match). */
  actions?: readonly YGOEndGameAction[];
  /** On top of `endGameActionLabels`, e.g. `{ rematch: "Ana wants a rematch: Accept" }`. */
  actionLabels?: YGOEndGameActionLabels;
}

/** What endReason reads off the board as the duel ended. */
export interface EndBoard {
  loser: number;
  /** Both players' names, by seat. */
  names: readonly (string | undefined)[];
  lifePoints: readonly (number | undefined)[];
  /** The seat this client plays; none for a spectator or a replay. */
  localPlayer?: number;
  /** The server's rules can end it (a bot duel): not every end above 0 life points is a surrender. */
  rulesCanEnd: boolean;
  /** This client's player pressed Surrender. */
  surrendered: boolean;
  /** Cards left in the loser's Deck. */
  deckLeft?: number;
  /** Somebody may have left instead of surrendering, and nobody here can tell (a replay). */
  unsure?: boolean;
}

/** Why the duel ended, in one sentence, or null when the board does not say. */
export function endReason({ loser, names, lifePoints, localPlayer, rulesCanEnd, surrendered, deckLeft, unsure }: EndBoard): string | null {
  const down = (seat: number) => typeof lifePoints[seat] === "number" && (lifePoints[seat] as number) <= 0;
  const mine = loser === localPlayer;
  const name = names[loser] || "The other player";
  if (down(0) && down(1)) return "Both players' life points reached 0.";
  if (down(loser)) return mine ? "Your life points reached 0." : `${name}'s life points reached 0.`;
  // Watching a bot duel: a surrender and an end by the rules reach a watcher as the same defeat.
  if (rulesCanEnd && localPlayer === undefined) return null;
  if (rulesCanEnd && !surrendered) {
    if (deckLeft === 0) return mine ? "You had no card left to draw." : `${name} had no card left to draw.`;
    return "The rules ended the duel.";
  }
  // The server gives the same defeat to a player who stayed away: only a pressed Surrender is one here.
  if (unsure || (mine && !surrendered)) return null;
  return mine ? "You surrendered." : `${name} surrendered.`;
}
