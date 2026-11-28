import { safeGetItem } from "../scripts/safe-storage";

/**
 * Which card image the board uses.
 *
 * The CDN keeps every card in two sizes (ygo-data get_cards_images.js):
 * - images/cards/<id>.jpg:       813x1185, ~140-200 KB
 * - images/cards_small/<id>.jpg: 268x391,  ~25 KB
 *
 * Card data carries the full image as `images.small_url` (ygo-core YGOCardPool). On phones the
 * board's cards are at most ~300 device pixels tall, so the small file looks the same at a sixth
 * of the bytes. The card zoom (Card Info) keeps the full image.
 *
 * "auto" (the default) picks the small file on small screens and slow or data-saver connections;
 * "small" and "full" force one. A failed small image falls back to the full one (YGOAssets).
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
