import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BOARD_DESYNC_AGAIN_MESSAGE, BOARD_DESYNC_MESSAGE, BOARD_DESYNC_RELOAD_GUARD_MS, BOARD_DESYNC_RELOAD_LABEL, handleBoardDesync, type BoardDesyncDeps } from "./board-desync";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { EventBus } from "../scripts/event-bus";
import { findAll, installMiniDom } from "../ui/components/player-hud/mini-dom.test-helper";
import { BoardDesyncBanner, BoardDesyncBannerView } from "../ui/components/board-desync/BoardDesyncBanner";

function deps(over: Partial<BoardDesyncDeps> = {}, store = new Map<string, string>()) {
  const d: BoardDesyncDeps = {
    live: true,
    show: vi.fn(),
    notify: vi.fn(),
    reloadPage: vi.fn(),
    now: () => 1_000_000,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } },
    ...over,
  };
  return { d, store };
}

describe("handleBoardDesync: the board lost the server's state (item 25d)", () => {
  it("shows the notice with a 'Reload the duel' button, and never reloads by itself", () => {
    vi.useFakeTimers();
    try {
      const { d } = deps();
      const notice = handleBoardDesync(d)!;
      expect(d.show).toHaveBeenCalledWith(notice);
      expect(notice.message).toBe(BOARD_DESYNC_MESSAGE);
      expect(notice.reloadLabel).toBe(BOARD_DESYNC_RELOAD_LABEL);
      vi.advanceTimersByTime(10 * 60_000);
      expect(d.reloadPage).not.toHaveBeenCalled();
      const html = renderToStaticMarkup(<BoardDesyncBannerView notice={notice} onReload={() => {}} />);
      expect(html).toContain(BOARD_DESYNC_MESSAGE);
      expect(html).toMatch(/<button[^>]*>Reload the duel<\/button>/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the button reloads the page, or calls the host's own reloadDuel", () => {
    const page = deps();
    expect(handleBoardDesync(page.d)!.reload()).toBe("reload");
    expect(page.d.reloadPage).toHaveBeenCalledTimes(1);
    const reloadDuel = vi.fn();
    const host = deps({ reloadDuel });
    expect(handleBoardDesync(host.d)!.reload()).toBe("host");
    expect(reloadDuel).toHaveBeenCalledTimes(1);
    expect(host.d.reloadPage).not.toHaveBeenCalled();
  });

  it("once a minute: a second press right after a reload only says so; later it reloads again", () => {
    const store = new Map<string, string>();
    expect(handleBoardDesync(deps({}, store).d)!.reload()).toBe("reload");
    const soon = deps({ now: () => 1_000_000 + 5_000 }, store);
    expect(handleBoardDesync(soon.d)!.reload()).toBe("told");
    expect(soon.d.notify).toHaveBeenCalledWith(BOARD_DESYNC_AGAIN_MESSAGE);
    expect(soon.d.reloadPage).not.toHaveBeenCalled();
    const later = deps({ now: () => 1_000_000 + BOARD_DESYNC_RELOAD_GUARD_MS + 1 }, store);
    expect(handleBoardDesync(later.d)!.reload()).toBe("reload");
  });

  it("a replay or the editor is left alone; no storage still reloads from the button", () => {
    const replay = deps({ live: false });
    expect(handleBoardDesync(replay.d)).toBeNull();
    expect(replay.d.show).not.toHaveBeenCalled();
    expect(handleBoardDesync(deps({ storage: null }).d)!.reload()).toBe("reload");
  });
});

it("the banner goes when the board was brought back", () => {
  const dom = installMiniDom(), root = createRoot(dom.container as never);
  try {
    const events = new EventBus<any>(); // eslint-disable-line @typescript-eslint/no-explicit-any
    act(() => root.render(<BoardDesyncBanner duel={{ events } as never} />));
    const banners = () => findAll(dom.container, (el) => el.className === "ygo-board-desync").length;
    act(() => events.dispatch("board-desync", { notice: { message: "m", reloadLabel: "r", reload: () => "told" } }));
    expect(banners()).toBe(1);
    act(() => events.dispatch("board-desync", { notice: null }));
    expect(banners()).toBe(0);
  } finally {
    act(() => root.unmount());
    dom.restore();
  }
});
