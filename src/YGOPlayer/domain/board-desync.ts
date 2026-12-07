/**
 * The board couldn't follow a timeline move (an undo / redo / jump of a hidden-information duel
 * that needs a card this client never saw: "card not found in S2-1", item 25d). The local board
 * is then not the server's any more. The player is told, with a "Reload the duel" button that
 * resyncs it from the server's full state: the host's reloadDuel, else a reload of the page.
 * Nothing reloads on its own (a reloaded page rejoining its running duel is still to be checked
 * in the web app). The button reloads at most once a minute (no reload loop).
 */
export const BOARD_DESYNC_MESSAGE = "The board lost track of the duel after that move.";
export const BOARD_DESYNC_RELOAD_LABEL = "Reload the duel";
export const BOARD_DESYNC_AGAIN_MESSAGE = "It was just reloaded. Wait a moment, then reload the page yourself if the board still looks wrong.";
/** No second reload from the button within this time of the last one. */
export const BOARD_DESYNC_RELOAD_GUARD_MS = 60_000;
const STORAGE_KEY = "ygo-board-desync-reload-at";

export interface BoardDesyncNotice {
  message: string;
  /** The button's action: reloads, or (inside the guard window) says why it doesn't. */
  reload(): "reload" | "host" | "told";
  reloadLabel: string;
}

export interface BoardDesyncDeps {
  /** A live duel against the server (a replay or the editor has nothing to resync from). */
  live: boolean;
  /** Shows the notice with its button. */
  show(notice: BoardDesyncNotice): void;
  /** Tells the player something else (the guard's message). */
  notify(message: string): void;
  /** The host's own full resync (optional). */
  reloadDuel?: () => void;
  reloadPage: () => void;
  now: () => number;
  storage?: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null;
}

/** Handles a desync: shows the notice and its button (never reloads by itself). Returns the notice, or null when ignored. */
export function handleBoardDesync(deps: BoardDesyncDeps): BoardDesyncNotice | null {
  if (!deps.live) return null;
  const notice: BoardDesyncNotice = {
    message: BOARD_DESYNC_MESSAGE,
    reloadLabel: BOARD_DESYNC_RELOAD_LABEL,
    reload: () => {
      let last = NaN;
      try { last = Number(deps.storage?.getItem(STORAGE_KEY) ?? NaN); } catch { /* storage unavailable */ }
      if (Number.isFinite(last) && deps.now() - last < BOARD_DESYNC_RELOAD_GUARD_MS) {
        deps.notify(BOARD_DESYNC_AGAIN_MESSAGE);
        return "told";
      }
      try { deps.storage?.setItem(STORAGE_KEY, String(deps.now())); } catch { /* storage unavailable */ }
      if (deps.reloadDuel) { deps.reloadDuel(); return "host"; }
      deps.reloadPage();
      return "reload";
    },
  };
  deps.show(notice);
  return notice;
}
