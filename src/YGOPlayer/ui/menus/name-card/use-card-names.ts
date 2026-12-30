import { useEffect, useRef, useState } from "react";
import { readCardNames, type CardName, type CardNamesAnswer } from "../../../domain/card-names";

/** How long the player must stop typing before the names are asked for. */
export const NAMES_TYPING_MS = 250;
/** After "rate limit": the server takes 20 questions in 10 s. */
export const NAMES_RATE_LIMIT_MS = 1000;
/** No connection, or no answer: asked again this often while the window is open. */
export const NAMES_RETRY_MS = 2000;
/** A request without an answer for this long counts as lost: the page itself waits for ever while connected. */
export const NAMES_ANSWER_MS = 5000;
/** Nothing done in the window for this long: the engine is asked whether it still has the question. */
export const NAMES_IDLE_MS = 30_000;

export interface CardNamesState {
  /** The last names the server sent, for the text `text` (null: none yet). */
  list: { text: string; names: CardName[]; more: boolean } | null;
  /** The last request got no names: it is asked again. */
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
 * an older text never replaces it. One request at a time: while one runs, the newest text waits for it.
 * An answer that came too late still counts, when it is for the text typed now and no newer one is here.
 *
 * "Gone" (the server has no such question) calls `onGone`, which asks the engine what it wants now: the
 * window closes with its question. Still open, the server says two things at once: from the second
 * "gone" on that counts as no names, asked again like a lost connection.
 */
export function useCardNames(ask: ((text: string) => Promise<unknown>) | undefined, text: string, onGone: () => void): CardNamesState {
  const [state, setState] = useState<CardNamesState>({ list: null, failed: false });
  const notBefore = useRef(0);
  const running = useRef<Promise<unknown> | null>(null);
  const gone = useRef(false);
  const requests = useRef(0);
  /** The request whose names are shown. */
  const shown = useRef<{ request: number; text: string } | null>(null);
  const latest = useRef({ ask, onGone, text });
  latest.current = { ask, onGone, text };

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const show = (request: number, answer: CardNamesAnswer) => {
      if (answer.kind !== "names" || text !== latest.current.text || request < (shown.current?.request ?? 0)) return;
      gone.current = false;
      shown.current = { request, text };
      setState({ list: { text, names: answer.names, more: answer.more }, failed: false });
    };
    const run = async () => {
      if (running.current) {
        await running.current;
        // Typed on meanwhile, or that one was told to wait.
        if (current) timer = setTimeout(run, Math.max(0, notBefore.current - Date.now()));
        return;
      }
      const id = ++requests.current;
      let limit: ReturnType<typeof setTimeout> | undefined;
      let late = false;
      const asked = Promise.resolve(latest.current.ask?.(text)).catch((error: unknown) => error).then(readCardNames);
      void asked.then((answer) => { if (late) show(id, answer); });
      const request = Promise.race([
        asked,
        new Promise<CardNamesAnswer>((resolve) => { limit = setTimeout(() => { late = true; resolve({ kind: "failed" }); }, NAMES_ANSWER_MS); }),
      ]);
      running.current = request;
      const answer = await request;
      clearTimeout(limit);
      running.current = null;
      if (answer.kind === "rate-limit") notBefore.current = Date.now() + NAMES_RATE_LIMIT_MS;
      if (!current) return;
      if (answer.kind === "names") {
        show(id, answer);
        return;
      }
      // A late answer to an earlier request brought them meanwhile.
      if (shown.current?.text === text && answer.kind !== "gone") {
        setState((s) => ({ ...s, failed: false }));
        return;
      }
      if (answer.kind === "failed" || (answer.kind === "gone" && gone.current)) setState((s) => ({ ...s, failed: true }));
      if (answer.kind === "gone") {
        gone.current = true;
        latest.current.onGone();
      }
      timer = setTimeout(() => { if (shown.current?.text !== text) void run(); }, answer.kind === "rate-limit" ? NAMES_RATE_LIMIT_MS : NAMES_RETRY_MS);
    };
    timer = setTimeout(run, Math.max(text ? NAMES_TYPING_MS : 0, notBefore.current - Date.now()));
    return () => { current = false; clearTimeout(timer); };
  }, [text]);

  return state;
}
