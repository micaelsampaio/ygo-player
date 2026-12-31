import type { SyntheticEvent } from "react";
import type { Card } from "ygo-core";
import { fullCardImageUrl } from "../core/card-images";
import { cardTileUrl, isKnownCard, isTokenCard, tokenTileUrl, type CardLike } from "../domain/card-tile";

/**
 * Card images that never show as a broken <img> (a token has no image of its own on the CDN, its
 * url 404s, and it used to show as an empty frame in "Choose 1-3 cards").
 *
 * A failed image steps through a fallback chain. A token: the board's token image (the one the
 * field draws every token with, ygo-core TokenCard: /images/token.jpg), then a tile drawn here
 * (token frame, name, ATK/DEF, "Token"), which can't fail. Any other card the viewer knows: a tile
 * with its name and frame, so a face-up card never looks like a face-down one. A card the viewer
 * does not know (a placeholder, id 0, or no card at all): the card back, never a name.
 *
 * Whoever draws a face-down card passes null here, not the card.
 */

export { isTokenCard, tokenTileUrl, type CardLike };

/** The images to try after a card's own one failed, in order. */
export function cardImageFallbacks(duel: { createCdnUrl?(path: string): string; cardBackUrl?(): string } | null | undefined, card: CardLike | null | undefined): string[] {
  const cdn = (path: string) => (typeof duel?.createCdnUrl === "function" ? [duel.createCdnUrl(path)] : []);
  // The WebP card back, then (if that is what failed) the PNG one.
  const backs = [...(typeof duel?.cardBackUrl === "function" ? [duel.cardBackUrl()] : []), ...cdn("/images/card_back.png")];
  if (isTokenCard(card)) return [...cdn("/images/token.jpg"), tokenTileUrl(card)];
  return card && isKnownCard(card) ? [cardTileUrl(card)] : [...new Set(backs)];
}

/** The url a small tile of `card` shows (YGOAssets.listImageUrl); none without card data. Whoever draws a card back doesn't ask. */
export function listImageUrl(duel: { assets?: { listImageUrl?(card: Pick<Card, "images">): string } }, card: Partial<Pick<Card, "images">> | null | undefined): string | undefined {
  const images = card?.images;
  return images?.small_url ? duel.assets?.listImageUrl?.({ images }) ?? images.small_url : undefined;
}

/** Moves a failed <img> to the next image of `fallbacks` it hasn't tried (none left: it stays). A small file's full one comes first. */
export function applyImageFallback(img: HTMLImageElement, fallbacks: readonly string[]): boolean {
  const full = fullCardImageUrl(img.getAttribute("src") ?? "");
  if (full) {
    img.src = full;
    return true;
  }
  const step = Number(img.dataset.ygoFallback ?? 0);
  for (let i = step; i < fallbacks.length; i++) {
    if (fallbacks[i] === img.getAttribute("src")) continue;
    img.dataset.ygoFallback = String(i + 1);
    img.dataset.ygoFallbackSrc = fallbacks[i];
    img.src = fallbacks[i];
    return true;
  }
  img.dataset.ygoFallback = String(fallbacks.length);
  return false;
}

/** onError for a card <img>: the card's fallback chain (see cardImageFallbacks). */
export function onCardImageError(duel: { createCdnUrl?(path: string): string; cardBackUrl?(): string } | null | undefined, card: CardLike | null | undefined) {
  return (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    // The same <img> shown another card (React keeps the node): its chain starts again.
    if (img.dataset.ygoFallbackSrc !== undefined && img.getAttribute("src") !== img.dataset.ygoFallbackSrc) img.dataset.ygoFallback = "0";
    applyImageFallback(img, cardImageFallbacks(duel, card));
  };
}
