/**
 * "Opponent is looking at their Graveyard" (Trello #335): which pile viewer a duelist has open,
 * told to the other duelist through ygo-socket-server's duel:viewing
 * (src/transport/handlers/zoneViewing.handler.ts).
 *
 * Only the zone's name and whose pile it is go over the wire, never the cards: a pile's size is
 * already on the field for both players, the Graveyard and face-up banished cards are public,
 * and the Deck and Extra Deck stay hidden. It is not a duel command, so it is never recorded
 * and replays never show it. Sent in duels between two people only (not bot duels, solo rooms
 * or replays); spectators neither send nor see it.
 */
import type { UiMenuState } from "../../ui-types";

export const VIEWING_ZONES = ["deck", "extra-deck", "graveyard", "banished"] as const;
export type ViewingZone = (typeof VIEWING_ZONES)[number];
/** Whose pile, from the viewer's side: their own, or the other duelist's. */
export type ViewingOwner = "own" | "opponent";

export interface ZoneView {
  zone: ViewingZone;
  owner: ViewingOwner;
}

/** The server event both ways. */
export const ZONE_VIEWING_EVENT = "duel:viewing";

const ZONE_LABELS: Record<ViewingZone, string> = {
  deck: "Deck",
  "extra-deck": "Extra Deck",
  graveyard: "Graveyard",
  banished: "banished cards",
};

/** The pile a viewer menu shows, and the player it belongs to (undefined: the viewer's own). */
function menuPile(menu: UiMenuState): { zone: ViewingZone; player?: number } | null {
  const data = (menu.data ?? {}) as Record<string, unknown>;
  const playerOf = (value: unknown): number | undefined => {
    const player = (value as { player?: unknown } | null | undefined)?.player;
    return typeof player === "number" ? player : undefined;
  };
  switch (menu.type) {
    case "gy": return { zone: "graveyard", player: playerOf(data.graveyard) };
    case "banish": return { zone: "banished", player: playerOf(data.banish) };
    case "extra-deck": return { zone: "extra-deck", player: typeof data.player === "number" ? data.player : playerOf(data.extraDeck) };
    case "view-main-deck": return { zone: "deck", player: playerOf(data.deck) };
    // "Show my deck while searching": always the searcher's own Main Deck.
    case "deck-search": return { zone: "deck" };
    default: return null;
  }
}

/** The pile viewer open on screen (the latest opened, if several), or null. */
export function openZoneView(menus: readonly UiMenuState[], localPlayer: number): ZoneView | null {
  for (let i = menus.length - 1; i >= 0; i--) {
    const menu = menus[i];
    if (!menu.visible) continue;
    const pile = menuPile(menu);
    if (!pile) continue;
    const owner: ViewingOwner = pile.player === undefined || pile.player === localPlayer ? "own" : "opponent";
    return { zone: pile.zone, owner };
  }
  return null;
}

export function sameZoneView(a: ZoneView | null, b: ZoneView | null): boolean {
  return a === b || (!!a && !!b && a.zone === b.zone && a.owner === b.owner);
}

/** Whether this client tells the other duelist what it is viewing: a seated player in a server
 * room against another person (no bot, not a solo room that plays both sides, not a replay). */
export function reportsZoneViewing(s: { isPlayerClient: boolean; roomId: string | null; options: unknown }): boolean {
  if (!s.isPlayerClient || !s.roomId) return false;
  const o = (s.options ?? {}) as { botDuel?: unknown; solo?: unknown; controlOpponentCards?: unknown; puzzle?: unknown };
  return !o.botDuel && !o.solo && !o.controlOpponentCards && !o.puzzle;
}

/** A duel:viewing event as the receiver gets it, or null when it isn't one (read defensively). */
export function readZoneViewing(data: unknown): (ZoneView & { open: boolean }) | null {
  if (!data || typeof data !== "object") return null;
  const { zone, owner, open } = data as Record<string, unknown>;
  if (typeof zone !== "string" || !(VIEWING_ZONES as readonly string[]).includes(zone)) return null;
  if (owner !== "own" && owner !== "opponent") return null;
  if (typeof open !== "boolean") return null;
  return { zone: zone as ViewingZone, owner, open };
}

/** What the opponent is viewing, as a sentence (screen readers, tooltips). `owner` is from THEIR
 * side: "own" is their pile. */
export function zoneViewingText(view: ZoneView): string {
  const whose = view.owner === "own" ? "their" : "your";
  return `Opponent is looking at ${whose} ${ZONE_LABELS[view.zone]}`;
}

/** The pill's short form, in the opponent's plate beside their name (the plate says who). */
export function zoneViewingLabel(view: ZoneView): string {
  const whose = view.owner === "own" ? "their" : "your";
  return `Viewing ${whose} ${ZONE_LABELS[view.zone]}`;
}

/** A viewer opened and closed within this time sends nothing (a quick peek or a stray tap). */
export const ZONE_VIEWING_COALESCE_MS = 300;
/** While a viewer stays open its state is sent again this often (a tab that closes mid-view
 * leaves the other side's banner up no longer than ZONE_VIEWING_STALE_MS). */
export const ZONE_VIEWING_KEEPALIVE_MS = 30_000;
/** The receiver drops a banner it has heard nothing about for this long. */
export const ZONE_VIEWING_STALE_MS = 75_000;

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
};

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Coalesces the viewer changes into the events sent: only a state that holds for
 * ZONE_VIEWING_COALESCE_MS is sent, an unchanged state is not sent twice, an open viewer is
 * re-sent every ZONE_VIEWING_KEEPALIVE_MS, and a close is always sent for an open that was.
 */
export class ZoneViewingSender {
  private sent: ZoneView | null = null;
  private pending: ZoneView | null = null;
  private flushTimer: unknown = null;
  private keepAliveTimer: unknown = null;

  constructor(
    private send: (payload: ZoneView & { open: boolean }) => void,
    private timers: Timers = realTimers,
  ) {}

  update(view: ZoneView | null): void {
    this.pending = view;
    if (this.flushTimer !== null) this.timers.clearTimeout(this.flushTimer);
    this.flushTimer = this.timers.setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, ZONE_VIEWING_COALESCE_MS);
  }

  /** Closes what was sent open, at once (the duel UI unmounts). */
  dispose(): void {
    if (this.flushTimer !== null) this.timers.clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pending = null;
    this.flush();
  }

  private flush(): void {
    const next = this.pending;
    if (sameZoneView(next, this.sent)) return;
    const prev = this.sent;
    this.sent = next;
    this.armKeepAlive();
    // Another viewer replacing the open one is just its open: the receiver shows the latest.
    if (next) this.send({ ...next, open: true });
    else if (prev) this.send({ ...prev, open: false });
  }

  private armKeepAlive(): void {
    if (this.keepAliveTimer !== null) this.timers.clearTimeout(this.keepAliveTimer);
    this.keepAliveTimer = null;
    if (!this.sent) return;
    this.keepAliveTimer = this.timers.setTimeout(() => {
      this.keepAliveTimer = null;
      if (!this.sent) return;
      this.send({ ...this.sent, open: true });
      this.armKeepAlive();
    }, ZONE_VIEWING_KEEPALIVE_MS);
  }
}
