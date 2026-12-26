import { safeGetItem } from "../scripts/safe-storage";
import { CARD_HEIGHT_SIZE, CARD_REVEAL_DISTANCE } from "../constants";
import type { CardLike } from "../domain/card-tile";

/**
 * Which card image the board uses.
 *
 * The CDN keeps every card in two sizes (ygo-data get_cards_images.js):
 * - images/cards/<id>.jpg:       813x1185, ~140-200 KB
 * - images/cards_small/<id>.jpg: 268x391,  ~25 KB
 *
 * Card data carries the full image as `images.small_url` (ygo-core YGOCardPool). On phones the
 * board's cards are at most ~300 device pixels tall, so the small file looks the same at a sixth
 * of the bytes. The enlarged card keeps the full image.
 *
 * "auto" (the default) picks the small file on small screens and slow or data-saver connections.
 * Elsewhere it goes by the screen (smallImageIsEnough): the small file for main deck cards while
 * even the largest drawing of one hardly stretches it, the full image for Extra Deck cards, whose
 * summon shows them close to the camera. "small" and "full" force one.
 * A failed small image falls back to the full one (YGOAssets).
 */
export type CardImageMode = "auto" | "small" | "full";

/** localStorage key that overrides the mode on one device ("small" | "full" | "auto"). */
export const CARD_IMAGE_MODE_STORAGE_KEY = "ygo-card-images";

/** "auto" uses the small images on viewports at most this wide (phones, small tablets)... */
export const SMALL_SCREEN_MAX_WIDTH = 820;
/** ...or at most this tall (phones in landscape). */
export const SMALL_SCREEN_MAX_HEIGHT = 500;

const FULL_CARD_IMAGE = /\/images\/cards\/([^/?#]+\.jpg)(?=$|[?#])/;
const SMALL_CARD_IMAGE = /\/images\/cards_small\/([^/?#]+\.jpg)(?=$|[?#])/;

/** The small variant of a full card image url; any other url (card back, tokens) is returned as is. */
export function smallCardImageUrl(url: string): string {
  return url.replace(FULL_CARD_IMAGE, "/images/cards_small/$1");
}

/** The full image of a small variant url, or null when `url` is not one. */
export function fullCardImageUrl(url: string): string | null {
  return SMALL_CARD_IMAGE.test(url) ? url.replace(SMALL_CARD_IMAGE, "/images/cards/$1") : null;
}

export interface CardImageEnvironment {
  width: number;
  height: number;
  saveData?: boolean;
  effectiveType?: string;
}

/** Whether `mode` resolves to the small images on this screen and connection. */
export function prefersSmallCardImages(mode: CardImageMode, env: CardImageEnvironment): boolean {
  if (mode === "small") return true;
  if (mode === "full") return false;
  if (env.saveData) return true;
  if (env.effectiveType && /^(slow-2g|2g|3g)$/.test(env.effectiveType)) return true;
  return env.width <= SMALL_SCREEN_MAX_WIDTH || env.height <= SMALL_SCREEN_MAX_HEIGHT;
}

/** The small file, in pixels. */
const SMALL_IMAGE_WIDTH = 268;
const SMALL_IMAGE_HEIGHT = 391;
/** How far a revealed card may stretch it: a board that fills a 1080 pixels high screen needs 1.125. */
const MAX_STRETCH = 1.13;
/** The widest card picture next to the board, in CSS pixels: Card Info (card-detail.css). The lists' are 100. */
const LIST_CARD_WIDTH = 109;

/** Whether the small file is sharp in Card Info and the lists and dialogs of a duel on this screen. */
export function smallImageFitsLists(mode: CardImageMode, pixelRatio: number): boolean {
  return mode !== "full" && LIST_CARD_WIDTH * pixelRatio <= SMALL_IMAGE_WIDTH;
}

export interface CardImageView {
  /** The tallest the board can get, in the pixels it draws (one per CSS pixel). */
  height: number;
  /** The camera's vertical field of view, in degrees. */
  fov: number;
  /** The screen's pixels per CSS pixel: the lists are HTML images. */
  pixelRatio: number;
}

/** Whether the small file is large enough for a main deck card at its largest: revealed on the board, or in a list. */
export function smallImageIsEnough({ height, fov, pixelRatio }: CardImageView): boolean {
  const visibleHeight = 2 * CARD_REVEAL_DISTANCE * Math.tan((fov * Math.PI) / 360);
  return (CARD_HEIGHT_SIZE / visibleHeight) * height <= SMALL_IMAGE_HEIGHT * MAX_STRETCH && LIST_CARD_WIDTH * pixelRatio <= SMALL_IMAGE_WIDTH;
}

/** An Extra Deck card, by its frame (card data carries it everywhere, also where the pile is unknown). */
export function isExtraDeckCard(card: CardLike): boolean {
  return /^(fusion|synchro|xyz|link)/.test(card.frameType ?? "");
}

function isMode(value: unknown): value is CardImageMode {
  return value === "auto" || value === "small" || value === "full";
}

/** The mode for this device: the localStorage override, else the host's config, else "auto". */
export function resolveCardImageMode(configured?: CardImageMode, storage?: Pick<Storage, "getItem">): CardImageMode {
  const stored = safeGetItem(CARD_IMAGE_MODE_STORAGE_KEY, storage);
  if (isMode(stored)) return stored;
  return isMode(configured) ? configured : "auto";
}

/** This browser's screen and connection, for prefersSmallCardImages. */
export function currentCardImageEnvironment(): CardImageEnvironment {
  const nav = (typeof navigator !== "undefined" ? navigator : undefined) as
    | (Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
    | undefined;
  return {
    width: typeof window !== "undefined" ? window.innerWidth : 1920,
    height: typeof window !== "undefined" ? window.innerHeight : 1080,
    saveData: nav?.connection?.saveData,
    effectiveType: nav?.connection?.effectiveType,
  };
}
