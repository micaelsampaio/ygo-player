/**
 * The board couldn't follow a timeline move (an undo / redo / jump of a hidden-information duel
 * that needs a card this client never saw: "card not found in S2-1", item 25d). The local board
 * is then not the server's any more, and no later command can be trusted to apply on it, so it is
 * resynced from the server's full state: the host's reloadDuel, else a reload of the page (a
 * reloaded duel page rejoins its running duel and gets the whole state, as a reconnect does).
 * A second desync right after a resync doesn't reload again (no reload loop): it only says so.
 */
export const BOARD_DESYNC_MESSAGE = "The board lost track of the duel after that move. Reloading it from the server…";
export const BOARD_DESYNC_AGAIN_MESSAGE = "The board lost track of the duel again. Reload the page to bring it back in sync.";
export const BOARD_DESYNC_RELOAD_DELAY_MS = 1500;
/** No second automatic reload within this time of the last one. */
export const BOARD_DESYNC_RELOAD_GUARD_MS = 60_000;
const STORAGE_KEY = "ygo-board-desync-reload-at";

export interface BoardDesyncDeps {
  /** A live duel against the server (a replay or the editor has nothing to resync from). */
  live: boolean;
  notify(message: string): void;
  /** The host's own full resync (optional). */
  reloadDuel?: () => void;
  reloadPage: () => void;
  now: () => number;
  storage?: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null;
  schedule: (fn: () => void, ms: number) => void;
}

/** Handles a desync: says so and resyncs, at most one automatic reload per guard window. Returns what it did. */
export function handleBoardDesync(deps: BoardDesyncDeps): "reload" | "host" | "told" | "ignored" {
  if (!deps.live) return "ignored";
  if (deps.reloadDuel) {
    deps.notify(BOARD_DESYNC_MESSAGE);
    deps.schedule(deps.reloadDuel, BOARD_DESYNC_RELOAD_DELAY_MS);
    return "host";
  }
  let last = NaN;
  try { last = Number(deps.storage?.getItem(STORAGE_KEY)); } catch { /* storage unavailable */ }
  if (Number.isFinite(last) && deps.now() - last < BOARD_DESYNC_RELOAD_GUARD_MS) {
    deps.notify(BOARD_DESYNC_AGAIN_MESSAGE);
    return "told";
  }
  try { deps.storage?.setItem(STORAGE_KEY, String(deps.now())); } catch { /* storage unavailable */ }
  deps.notify(BOARD_DESYNC_MESSAGE);
  deps.schedule(deps.reloadPage, BOARD_DESYNC_RELOAD_DELAY_MS);
  return "reload";
}
