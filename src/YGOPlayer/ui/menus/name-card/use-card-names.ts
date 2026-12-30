import { useEffect, useRef, useState } from "react";
import { readCardNames, type CardName } from "../../../domain/card-names";

/** How long the player must stop typing before the names are asked for. */
export const NAMES_TYPING_MS = 250;
/** After "rate limit": the server takes 20 questions in 10 s. */
export const NAMES_RATE_LIMIT_MS = 1000;
/** No connection, or no answer: asked again this often while the window is open. */
export const NAMES_RETRY_MS = 2000;

export interface CardNamesState {
  /** The last names the server sent, for the text `text` (null: none yet). */
  list: { text: string; names: CardName[]; more: boolean } | null;
  /** The last question got no names: it is asked again. */
  failed: boolean;
}

/** The line over the cards: what they are, or why there are none. */
export function namesStatusText({ list, failed }: CardNamesState, text: string): string {
  if (failed) return "The card names didn't load. Trying again…";
  if (!list) return "Loading card names…";
  if (list.text !== text) return "Searching…";
  if (!list.names.length) return text ? "No cards match." : "Type a card name to search.";
  if (!text) return "Your cards and the open cards. Type to search all cards.";
  if (list.more) return `The first ${list.names.length} cards. Type more of the name to see others.`;
  return list.names.length === 1 ? "1 card" : `${list.names.length} cards`;
}

/**
 * The card names that fit `text` (trimmed), from the server. Nothing typed asks at once, for the
 * player's own and the open cards. The last list stays until the next one is here, and an answer to
 * an older text never replaces it.
 */
export function useCardNames(ask: ((text: string) => Promise<unknown>) | undefined, text: string, onGone: () => void): CardNamesState {
  const [state, setState] = useState<CardNamesState>({ list: null, failed: false });
  const notBefore = useRef(0);
  const latest = useRef({ ask, onGone });
  latest.current = { ask, onGone };

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      const raw = await Promise.resolve(latest.current.ask?.(text)).catch((error: unknown) => error);
      const answer = readCardNames(raw);
      if (answer.kind === "rate-limit") notBefore.current = Date.now() + NAMES_RATE_LIMIT_MS;
      if (!current) return;
      if (answer.kind === "names") setState({ list: { text, names: answer.names, more: answer.more }, failed: false });
      else if (answer.kind === "gone") latest.current.onGone();
      else {
        if (answer.kind === "failed") setState((s) => ({ ...s, failed: true }));
        timer = setTimeout(run, answer.kind === "failed" ? NAMES_RETRY_MS : NAMES_RATE_LIMIT_MS);
      }
    };
    timer = setTimeout(run, Math.max(text ? NAMES_TYPING_MS : 0, notBefore.current - Date.now()));
    return () => { current = false; clearTimeout(timer); };
  }, [text]);

  return state;
}
