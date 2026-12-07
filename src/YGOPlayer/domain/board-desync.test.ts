import { describe, expect, it, vi } from "vitest";
import { BOARD_DESYNC_AGAIN_MESSAGE, BOARD_DESYNC_MESSAGE, BOARD_DESYNC_RELOAD_GUARD_MS, handleBoardDesync, type BoardDesyncDeps } from "./board-desync";

function deps(over: Partial<BoardDesyncDeps> = {}) {
  const store = new Map<string, string>();
  const scheduled: Array<() => void> = [];
  const d: BoardDesyncDeps = {
    live: true,
    notify: vi.fn(),
    reloadPage: vi.fn(),
    now: () => 1_000_000,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } },
    schedule: (fn) => { scheduled.push(fn); },
    ...over,
  };
  return { d, store, scheduled };
}

describe("handleBoardDesync: a board that lost the server's state resyncs, once (item 25d)", () => {
  it("says so and reloads the duel page (it rejoins the running duel with the full state)", () => {
    const { d, scheduled } = deps();
    expect(handleBoardDesync(d)).toBe("reload");
    expect(d.notify).toHaveBeenCalledWith(BOARD_DESYNC_MESSAGE);
    scheduled.forEach((fn) => fn());
    expect(d.reloadPage).toHaveBeenCalledTimes(1);
  });

  it("the host's own resync when it has one", () => {
    const reloadDuel = vi.fn();
    const { d, scheduled } = deps({ reloadDuel });
    expect(handleBoardDesync(d)).toBe("host");
    scheduled.forEach((fn) => fn());
    expect(reloadDuel).toHaveBeenCalledTimes(1);
    expect(d.reloadPage).not.toHaveBeenCalled();
  });

  it("no reload loop: a second desync soon after a reload only says so; later it reloads again", () => {
    const { d, store } = deps();
    handleBoardDesync(d);
    const again = deps({ storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }, now: () => 1_000_000 + 5_000 });
    expect(handleBoardDesync(again.d)).toBe("told");
    expect(again.d.notify).toHaveBeenCalledWith(BOARD_DESYNC_AGAIN_MESSAGE);
    const later = deps({ storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }, now: () => 1_000_000 + BOARD_DESYNC_RELOAD_GUARD_MS + 1 });
    expect(handleBoardDesync(later.d)).toBe("reload");
  });

  it("a replay or the editor has nothing to resync from; no storage still reloads", () => {
    expect(handleBoardDesync(deps({ live: false }).d)).toBe("ignored");
    expect(handleBoardDesync(deps({ storage: null }).d)).toBe("reload");
  });
});
