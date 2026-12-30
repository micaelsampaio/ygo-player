/**
 * "Declare a card name": what ygo-socket-server answers to duel:assist:names, read once here.
 * No React, so it stays unit-testable on its own.
 */

/** The window this player has for a card name, as every assist query says it (`shows`). */
export const SHOWS_CARD_NAMES = ["announceCard"];

export interface CardName {
  id: number;
  name: string;
  type?: string;
  frameType?: string;
}

export type CardNamesAnswer =
  /** `more`: other names fit too. */
  | { kind: "names"; names: CardName[]; more: boolean }
  /** The question is gone: close the window and ask the engine again. */
  | { kind: "gone" }
  | { kind: "rate-limit" }
  /** No connection, a lost answer or anything else: ask again. */
  | { kind: "failed" };

/** The server reads at most this much text. */
export const CARD_NAME_TEXT_MAX = 100;

export function readCardNames(raw: unknown): CardNamesAnswer {
  const answer = (raw ?? {}) as { available?: unknown; names?: unknown; more?: unknown; error?: unknown };
  if (answer.error === "rate limit") return { kind: "rate-limit" };
  if (answer.available === false && !answer.error) return { kind: "gone" };
  if (answer.available !== true || !Array.isArray(answer.names)) return { kind: "failed" };
  const names = answer.names.filter((n): n is CardName => typeof n?.id === "number" && typeof n?.name === "string");
  return { kind: "names", names, more: answer.more === true };
}

/** Where an arrow key goes from card `index` of `count`, `columns` in a row. -1: up, out of the cards. Null: not an arrow. */
export function moveInGrid(key: string, index: number, count: number, columns: number): number | null {
  const last = count - 1;
  switch (key) {
    case "ArrowRight": return Math.min(last, index + 1);
    case "ArrowLeft": return Math.max(0, index - 1);
    case "ArrowDown": return Math.min(last, index + columns);
    case "ArrowUp": return index < columns ? -1 : index - columns;
    default: return null;
  }
}
