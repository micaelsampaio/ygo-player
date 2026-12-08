import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UiMenuState } from "../../ui-types";
import { roomEventFor } from "../../../core/room-events";
import { EventBus } from "../../../scripts/event-bus";
import type { YGODuelUIEvents } from "../../../core/YGODuelUIEvents";
import { watchOpponentZoneView } from "./ZoneViewing";
import {
  openZoneView,
  readZoneViewing,
  reportsZoneViewing,
  ZONE_VIEWING_COALESCE_MS,
  ZONE_VIEWING_KEEPALIVE_MS,
  ZONE_VIEWING_STALE_MS,
  ZoneViewingSender,
  zoneViewingLabel,
  zoneViewingText,
} from "./zone-viewing";

const menu = (type: string, data: object = {}, visible = true): UiMenuState => ({ group: "game-overlay", type, data, visible });
// Pile objects as the menus carry them (game/Graveyard.ts etc.), cards included: none may leak.
const cards = [{ id: 14558127, name: "Ash Blossom" }];
const gy = (player: number) => menu("gy", { graveyard: { player, cards } });
const banish = (player: number) => menu("banish", { banish: { player, cards } });
const extra = (player: number) => menu("extra-deck", { player, extraDeck: { player, cards } });
const deck = (player: number) => ({ ...menu("view-main-deck", { deck: { player, cards } }), group: "game-popup" });

describe("openZoneView", () => {
  it("names each pile viewer and whose pile it is, from the viewer's seat", () => {
    expect(openZoneView([gy(0)], 0)).toEqual({ zone: "graveyard", owner: "own" });
    expect(openZoneView([gy(1)], 0)).toEqual({ zone: "graveyard", owner: "opponent" });
    expect(openZoneView([banish(1)], 1)).toEqual({ zone: "banished", owner: "own" });
    expect(openZoneView([extra(0)], 1)).toEqual({ zone: "extra-deck", owner: "opponent" });
    expect(openZoneView([deck(0)], 0)).toEqual({ zone: "deck", owner: "own" });
    expect(openZoneView([{ ...menu("deck-search"), group: "game-popup" }], 1)).toEqual({ zone: "deck", owner: "own" });
  });

  it("the latest viewer wins; hidden viewers and other menus don't count", () => {
    expect(openZoneView([gy(0), deck(0)], 0)).toEqual({ zone: "deck", owner: "own" });
    expect(openZoneView([gy(1), menu("settings-menu")], 0)).toEqual({ zone: "graveyard", owner: "opponent" });
    expect(openZoneView([{ ...gy(0), visible: false }], 0)).toBeNull();
    expect(openZoneView([menu("xyz-monster-materials"), menu("select-card-menu"), menu("duel-endgame-overlay")], 0)).toBeNull();
    expect(openZoneView([], 0)).toBeNull();
  });
});

describe("zoneViewingText", () => {
  it("says whose pile from the receiver's side", () => {
    expect(zoneViewingText({ zone: "graveyard", owner: "own" })).toBe("Opponent is looking at their Graveyard");
    expect(zoneViewingText({ zone: "graveyard", owner: "opponent" })).toBe("Opponent is looking at your Graveyard");
    expect(zoneViewingText({ zone: "extra-deck", owner: "own" })).toBe("Opponent is looking at their Extra Deck");
    expect(zoneViewingText({ zone: "deck", owner: "own" })).toBe("Opponent is looking at their Deck");
    expect(zoneViewingText({ zone: "banished", owner: "opponent" })).toBe("Opponent is looking at your banished cards");
    expect(zoneViewingLabel({ zone: "graveyard", owner: "own" })).toBe("Viewing their Graveyard");
    expect(zoneViewingLabel({ zone: "extra-deck", owner: "opponent" })).toBe("Viewing your Extra Deck");
  });
});

describe("readZoneViewing", () => {
  it("reads the event, ignoring anything else in it", () => {
    expect(readZoneViewing({ roomId: "r1", zone: "banished", owner: "opponent", open: true, cards })).toEqual({ zone: "banished", owner: "opponent", open: true });
  });
  it("refuses anything off", () => {
    for (const bad of [null, "x", { zone: "hand", owner: "own", open: true }, { zone: "deck", owner: "x", open: true }, { zone: "deck", owner: "own" }]) {
      expect(readZoneViewing(bad)).toBeNull();
    }
  });
  it("is a room event of this duel's room only", () => {
    expect(roomEventFor("duel:viewing", { roomId: "r1" }, "r1")).toBe("opponent-zone-viewing");
    expect(roomEventFor("duel:viewing", { roomId: "r2" }, "r1")).toBeNull();
  });
});

describe("reportsZoneViewing", () => {
  const base = { isPlayerClient: true, roomId: "r1", options: {} };
  it("only a seated player in a room against another person", () => {
    expect(reportsZoneViewing(base)).toBe(true);
    expect(reportsZoneViewing({ ...base, isPlayerClient: false })).toBe(false);
    expect(reportsZoneViewing({ ...base, roomId: null })).toBe(false);
    expect(reportsZoneViewing({ ...base, options: { botDuel: true } })).toBe(false);
    expect(reportsZoneViewing({ ...base, options: { solo: true } })).toBe(false);
    expect(reportsZoneViewing({ ...base, options: { controlOpponentCards: true } })).toBe(false);
    expect(reportsZoneViewing({ ...base, options: { puzzle: { id: "p" } } })).toBe(false);
  });
});

describe("ZoneViewingSender", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("hidden info: sends only {zone, owner, open}", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update(openZoneView([deck(0)], 0));
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    expect(send).toHaveBeenCalledTimes(1);
    const payload = send.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(["open", "owner", "zone"]);
    expect(payload).toEqual({ zone: "deck", owner: "own", open: true });
    expect(JSON.stringify(payload)).not.toMatch(/14558127|Ash/);
  });

  it("open then close", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update({ zone: "graveyard", owner: "opponent" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    sender.update(null);
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    expect(send.mock.calls.map((c) => c[0])).toEqual([
      { zone: "graveyard", owner: "opponent", open: true },
      { zone: "graveyard", owner: "opponent", open: false },
    ]);
  });

  it("coalesces: a quick peek sends nothing, flicker sends only the state that holds", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update({ zone: "graveyard", owner: "own" });
    vi.advanceTimersByTime(100);
    sender.update(null);
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    expect(send).not.toHaveBeenCalled();
    sender.update({ zone: "banished", owner: "own" });
    sender.update({ zone: "extra-deck", owner: "own" });
    sender.update({ zone: "extra-deck", owner: "own" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    expect(send.mock.calls.map((c) => c[0])).toEqual([{ zone: "extra-deck", owner: "own", open: true }]);
  });

  it("switching viewers sends the new one's open; the same state is never sent twice", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update({ zone: "graveyard", owner: "own" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    sender.update({ zone: "graveyard", owner: "own" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    sender.update({ zone: "banished", owner: "opponent" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    expect(send.mock.calls.map((c) => c[0])).toEqual([
      { zone: "graveyard", owner: "own", open: true },
      { zone: "banished", owner: "opponent", open: true },
    ]);
  });

  it("re-sends an open viewer as a keepalive, and stops once closed", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update({ zone: "deck", owner: "own" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    vi.advanceTimersByTime(ZONE_VIEWING_KEEPALIVE_MS * 2);
    expect(send).toHaveBeenCalledTimes(3);
    sender.update(null);
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS + ZONE_VIEWING_KEEPALIVE_MS * 3);
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls[3][0]).toEqual({ zone: "deck", owner: "own", open: false });
  });

  it("dispose closes an open viewer at once", () => {
    const send = vi.fn();
    const sender = new ZoneViewingSender(send);
    sender.update({ zone: "graveyard", owner: "own" });
    vi.advanceTimersByTime(ZONE_VIEWING_COALESCE_MS);
    sender.dispose();
    expect(send.mock.calls.at(-1)?.[0]).toEqual({ zone: "graveyard", owner: "own", open: false });
    vi.advanceTimersByTime(ZONE_VIEWING_KEEPALIVE_MS * 2);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("watchOpponentZoneView (the receiving side)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const setup = () => {
    const bus = new EventBus<Pick<YGODuelUIEvents, "opponent-zone-viewing">>();
    const changes: unknown[] = [];
    const stop = watchOpponentZoneView(bus, (view) => changes.push(view));
    return { bus, changes, stop };
  };

  it("shows while open, gone when closed", () => {
    const { bus, changes } = setup();
    bus.dispatch("opponent-zone-viewing", { roomId: "r1", zone: "graveyard", owner: "own", open: true });
    bus.dispatch("opponent-zone-viewing", { roomId: "r1", zone: "graveyard", owner: "own", open: false });
    expect(changes).toEqual([{ zone: "graveyard", owner: "own" }, null]);
  });

  it("drops a stale banner (a tab gone mid-view); a keepalive keeps it", () => {
    const { bus, changes } = setup();
    bus.dispatch("opponent-zone-viewing", { zone: "deck", owner: "own", open: true });
    vi.advanceTimersByTime(ZONE_VIEWING_KEEPALIVE_MS);
    bus.dispatch("opponent-zone-viewing", { zone: "deck", owner: "own", open: true });
    vi.advanceTimersByTime(ZONE_VIEWING_STALE_MS - 1);
    expect(changes.at(-1)).toEqual({ zone: "deck", owner: "own" });
    vi.advanceTimersByTime(1);
    expect(changes.at(-1)).toBeNull();
  });

  it("ignores malformed events, and stops listening", () => {
    const { bus, changes, stop } = setup();
    bus.dispatch("opponent-zone-viewing", { zone: "hand", owner: "own", open: true });
    stop();
    bus.dispatch("opponent-zone-viewing", { zone: "graveyard", owner: "own", open: true });
    expect(changes).toEqual([]);
  });
});
