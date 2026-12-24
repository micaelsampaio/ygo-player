/**
 * Slim mode (duel settings, off by default): a lighter duel view for slow
 * machines and busy browsers. One setting, `slimMode`, drives every change:
 *
 *  - the 3D view draws at most SLIM_FPS frames a second instead of every
 *    display frame. The profile of a local bot duel (item 26) found the
 *    render loop the biggest main-thread cost by far: ~750 WebGL draw calls a
 *    frame at 60 fps even on a still board, ~10x the React work;
 *  - no shadow pass (it draws the scene a second time) and no bloom/vignette
 *    post-processing;
 *  - the "Reduce animations" effects (no attack arrow, shakes, flashes,
 *    sparks, coin flips; CSS animations stop) and no command timeline in a duel, through
 *    the root class SLIM_CLASS.
 *
 * The rules, the duel's state and input handling are untouched: a skipped
 * frame only delays drawing (the next frame's delta covers the time), and
 * clicks are handled by DOM events, not by the render loop.
 */

export const SLIM_FPS = 30;
/** A frame is drawn once this much time has passed since the last one (a little under 1000 / SLIM_FPS, so a 60 Hz display draws every other frame). */
export const SLIM_FRAME_MS = 1000 / SLIM_FPS - 2;
/** The player's root class while slim mode is on. */
export const SLIM_CLASS = "ygo-slim";

/** What isSlimMode reads (a YGOPlayerSettingsAdapter satisfies it). */
export interface SlimSettings {
  getConfigFromPath?(key: "slimMode" | "reduceAnimations"): unknown;
}

export function isSlimMode(settings: SlimSettings | null | undefined): boolean {
  return settings?.getConfigFromPath?.("slimMode") === true;
}

/** Whether the render loop draws this frame: always, unless slim and the last frame is too recent. */
export function shouldDrawFrame(slim: boolean, now: number, lastDrawn: number): boolean {
  return !slim || now - lastDrawn >= SLIM_FRAME_MS;
}

/** Animations are reduced when the player asked for it or slim mode is on. */
export function animationsReduced(settings: SlimSettings | null | undefined): boolean {
  return !!settings?.getConfigFromPath?.("reduceAnimations") || isSlimMode(settings);
}

/**
 * The one "Visuals" setting (item 32) replaces the "Reduce animations" and "Slim mode"
 * checkboxes: Full (everything on), Reduced animations, or Slim (the lightest, with reduced
 * animations). The level is stored as `visuals`; `reduceAnimations` and `slimMode` stay the
 * flags every effect reads, and visualsFlags below is the ONE place a level maps to them.
 */
export type VisualsLevel = "full" | "reduced" | "slim";
export const VISUALS_LEVELS: readonly VisualsLevel[] = ["full", "reduced", "slim"];

export function isVisualsLevel(value: unknown): value is VisualsLevel {
  return typeof value === "string" && (VISUALS_LEVELS as readonly string[]).includes(value);
}

/** The flags a Visuals level sets (slim includes the reduced animations). */
export function visualsFlags(level: VisualsLevel): { reduceAnimations: boolean; slimMode: boolean } {
  return { reduceAnimations: level !== "full", slimMode: level === "slim" };
}

/** The OS asks for less motion (prefers-reduced-motion: reduce); false when it can't be read. */
export function osPrefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * The Visuals level from the saved settings. A saved `visuals` wins; settings saved before it
 * (the old checkboxes, read for one release) map slimMode → Slim, else reduceAnimations →
 * Reduced, else Full; with neither saved, Reduced when the OS asks for less motion, else Full.
 */
export function migrateVisuals(saved: unknown, osReduced: boolean): VisualsLevel {
  const s = saved !== null && typeof saved === "object" ? (saved as Record<string, unknown>) : {};
  if (isVisualsLevel(s.visuals)) return s.visuals;
  if (s.slimMode === true) return "slim";
  if (s.reduceAnimations === true) return "reduced";
  if ("slimMode" in s || "reduceAnimations" in s) return "full";
  return osReduced ? "reduced" : "full";
}
