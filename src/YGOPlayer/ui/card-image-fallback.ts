import type { SyntheticEvent } from "react";

/**
 * Card images that never show as a broken <img> (item 38: Nibiru's Primal Being Token was an empty
 * frame in "Choose 1-3 cards": a token has no image of its own on the CDN, its url 404s).
 *
 * A failed image steps through a fallback chain. A token: the board's token image (the one the
 * field draws every token with, ygo-core TokenCard: /images/token.jpg), then a tile drawn here
 * (token frame, name, ATK/DEF, "Token"), which can't fail. Any other card: the card back.
 */

/** What a fallback needs to know about the card (card data, a Card, or nothing known). */
export interface CardLike {
  name?: string;
  type?: string;
  typeline?: string[];
  frameType?: string;
  atk?: number | null;
  def?: number | null;
}

export function isTokenCard(card: CardLike | null | undefined): boolean {
  if (!card) return false;
  return card.frameType === "token" || /\bToken\b/.test(card.type ?? "") || (card.typeline ?? []).includes("Token");
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
const stat = (v: number | null | undefined) => (typeof v === "number" && v >= 0 ? String(v) : "?");

/** A token card drawn as an SVG (a data url, so it can't fail to load), card-sized (268x391). */
export function tokenTileUrl(card: CardLike | null | undefined): string {
  const name = (card?.name || "Token").trim();
  // Two lines of up to ~18 characters each for a long name ("Primal Being Token").
  const words = name.split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + w).length <= 18) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = `${shown[1].slice(0, 16)}…`;
  const nameText = shown.map((l, i) => `<text x="134" y="${shown.length === 1 ? 58 : 46 + i * 26}" text-anchor="middle" font-size="22" font-weight="700" fill="#1f2430">${escapeXml(l)}</text>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="268" height="391" viewBox="0 0 268 391">`
    + `<rect width="268" height="391" rx="12" fill="#8d8d8d"/><rect x="10" y="10" width="248" height="371" rx="8" fill="#c9c9c9" stroke="#5b5b5b" stroke-width="2"/>`
    + `<rect x="18" y="18" width="232" height="66" rx="4" fill="#e8e8e8"/>${nameText}`
    + `<rect x="30" y="96" width="208" height="186" rx="2" fill="#9aa3ad" stroke="#5b5b5b"/>`
    + `<circle cx="134" cy="189" r="54" fill="none" stroke="#e8e8e8" stroke-width="10"/><text x="134" y="204" text-anchor="middle" font-size="44" font-weight="700" fill="#e8e8e8">T</text>`
    + `<text x="134" y="316" text-anchor="middle" font-size="24" font-weight="700" fill="#1f2430">Token</text>`
    + `<text x="134" y="358" text-anchor="middle" font-size="22" font-weight="700" fill="#1f2430">ATK ${stat(card?.atk)} / DEF ${stat(card?.def)}</text>`
    + `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The images to try after a card's own one failed, in order. */
export function cardImageFallbacks(duel: { createCdnUrl?(path: string): string; cardBackUrl?(): string } | null | undefined, card: CardLike | null | undefined): string[] {
  const cdn = (path: string) => (typeof duel?.createCdnUrl === "function" ? [duel.createCdnUrl(path)] : []);
  // The WebP card back, then (if that is what failed) the PNG one.
  const backs = [...(typeof duel?.cardBackUrl === "function" ? [duel.cardBackUrl()] : []), ...cdn("/images/card_back.png")];
  return isTokenCard(card) ? [...cdn("/images/token.jpg"), tokenTileUrl(card)] : [...new Set(backs)];
}

/** Moves a failed <img> to the next image of `fallbacks` it hasn't tried (none left: it stays). */
export function applyImageFallback(img: HTMLImageElement, fallbacks: readonly string[]): boolean {
  const step = Number(img.dataset.ygoFallback ?? 0);
  for (let i = step; i < fallbacks.length; i++) {
    if (fallbacks[i] === img.getAttribute("src")) continue;
    img.dataset.ygoFallback = String(i + 1);
    img.src = fallbacks[i];
    return true;
  }
  img.dataset.ygoFallback = String(fallbacks.length);
  return false;
}

/** onError for a card <img>: the card's fallback chain (see cardImageFallbacks). */
export function onCardImageError(duel: { createCdnUrl?(path: string): string; cardBackUrl?(): string } | null | undefined, card: CardLike | null | undefined) {
  return (event: SyntheticEvent<HTMLImageElement>) => { applyImageFallback(event.currentTarget, cardImageFallbacks(duel, card)); };
}
