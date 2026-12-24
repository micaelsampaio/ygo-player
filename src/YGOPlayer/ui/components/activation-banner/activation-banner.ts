/**
 * Master Duel-style "Opponent activated" banner: the pure rules (which
 * activations get one, its text, the queue). No React / three imports, so
 * it stays unit-testable.
 */
import { HIDDEN_CARD_ID } from "ygo-core";
import { effectDisplayText } from "../../../domain/activated-effect";
import type { CardActivatedEvent } from "../../../domain/card-activated";
import type { TextRange } from "../../../domain/activated-effect";
import type { Card } from "ygo-core";

export type { CardActivatedEvent };

export type ActivationKind = "spell" | "trap" | "effect";

export interface ActivationBannerContent {
  kind: ActivationKind;
  label: string;
  name: string;
  chainLink?: number;
  /** The activated effect's text, whitespace collapsed, "●" lines kept apart (the banner shows up to five lines). */
  text?: string;
  /** The card, for its detail on a click (item 59), and where `text` is in its text (underlined there). */
  card?: Card;
  highlight?: TextRange[];
  /** Its Activate's commandId (a "card-activation-updated" updates its text and highlight, item 66). */
  commandId?: number;
}

export interface ActivationBannerItem extends ActivationBannerContent {
  id: number;
}

/** How long a banner stays up at 1x speed (its CSS animation is the same length). */
export const ACTIVATION_BANNER_MS = 3200;
/** Most banners stacked at once: an older one leaves early when a newer one comes. */
export const MAX_ACTIVATION_BANNERS = 3;

export function activationKind(frameType: string | undefined): ActivationKind {
  if (frameType?.startsWith("spell")) return "spell";
  if (frameType?.startsWith("trap")) return "trap";
  return "effect";
}

/** "Opponent activated a Trap" / "... a Spell" / "... an effect". */
export function activationLabel(kind: ActivationKind): string {
  if (kind === "spell") return "Opponent activated a Spell";
  if (kind === "trap") return "Opponent activated a Trap";
  return "Opponent activated an effect";
}

/** A Pendulum Monster placed as a scale: no effect was used, so none is shown. */
const SCALE_LABEL = "Opponent placed a Pendulum Scale";

/** A card the viewer can't see (hidden-info duels send id 0) or without data: never named. */
export function isHiddenActivation(event: Pick<CardActivatedEvent, "cardId" | "name">): boolean {
  return !event.cardId || event.cardId === HIDDEN_CARD_ID || !event.name?.trim();
}

/**
 * The banner an activation gets, or null: only the opponent's (the side that
 * isn't the perspective player's), not while the board is recovering
 * (replay scrubbing, undo), not with the setting off, never for a hidden card.
 */
export function activationBanner(
  event: CardActivatedEvent,
  { isOpponent, enabled, recovering }: { isOpponent: boolean; enabled: boolean; recovering: boolean },
): ActivationBannerContent | null {
  if (!enabled || recovering || !isOpponent || isHiddenActivation(event)) return null;
  if (event.scale) return { kind: "effect", label: SCALE_LABEL, name: event.name!.trim(), card: event.card };
  const kind = activationKind(event.frameType);
  return {
    kind,
    label: activationLabel(kind),
    name: event.name!.trim(),
    chainLink: event.chainLink && event.chainLink > 0 ? event.chainLink : undefined,
    text: (event.desc && effectDisplayText(event.desc)) || undefined,
    card: event.card,
    highlight: event.highlight,
    ...(typeof event.commandId === "number" ? { commandId: event.commandId } : {}),
  };
}

/** The banners with that activation's text and highlight replaced (its option arrived after it, item 66). */
export function updateActivationBanners<T extends ActivationBannerContent>(
  shown: T[],
  update: { commandId: number; desc?: string; highlight: TextRange[] },
): T[] {
  if (!shown.some((s) => s.commandId === update.commandId)) return shown;
  return shown.map((s) =>
    s.commandId === update.commandId
      ? { ...s, text: (update.desc && effectDisplayText(update.desc)) || s.text, highlight: update.highlight }
      : s,
  );
}

/** The name line: "Ash Blossom & Joyous Spring · CL 2". */
export function activationTitle(banner: Pick<ActivationBannerContent, "name" | "chainLink">): string {
  return banner.chainLink ? `${banner.name} · CL ${banner.chainLink}` : banner.name;
}

/** Newest first, at most `max`. */
export function pushActivationBanner<T>(list: T[], banner: T, max = MAX_ACTIVATION_BANNERS): T[] {
  return [banner, ...list].slice(0, max);
}

/** A faster game speed shortens the banner too (never longer than at 1x). */
export function activationBannerMs(timeScale: number | undefined): number {
  const scale = typeof timeScale === "number" && timeScale > 1 ? timeScale : 1;
  return Math.round(ACTIVATION_BANNER_MS / scale);
}

/** The gap between the opponent's HUD and the banners under it. */
export const BANNER_HUD_GAP_PX = 8;

/**
 * The banners' top (px, in their positioned parent) just under the opponent's HUD, whose size
 * changes with the layout (scaled on phones and tablets, a turn chip on some turns). Null when
 * there is no HUD to measure: the stylesheet's top then applies.
 */
export function bannerTopUnderHud(hud: { bottom: number } | null | undefined, parent: { top: number } | null | undefined): number | null {
  if (!hud || !parent || !(hud.bottom > parent.top)) return null;
  return Math.round(hud.bottom - parent.top + BANNER_HUD_GAP_PX);
}
