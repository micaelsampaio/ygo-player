import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TurnHintBanner } from "./turn-hint-banner";
import { FirstDuelTips } from "../components/first-duel-tips/FirstDuelTips";
import { turnHintFor } from "../turn-hint";
import { YGOClientType } from "ygo-core";

describe("TurnHintBanner", () => {
  const hint = turnHintFor({
    phase: "Main Phase 1", pending: "idle", isLocalTurn: true, hasPrompt: false,
    nextPhaseLabel: "Battle Phase", canPass: false, playedName: null, botDuel: true,
  })!;

  it("is a polite status line with its move as the button, and ✕", () => {
    const html = renderToStaticMarkup(<TurnHintBanner hint={hint} busy={false} onAction={vi.fn()} onDismiss={vi.fn()} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Your turn: tap a glowing card in your hand to play it, or End Turn when you&#x27;re done.");
    expect(html).toMatch(/class="ygo-turn-hint-action"[^>]*>End Turn<\/button>/);
    expect(html).toContain('aria-label="Hide these hints for good"');
  });

  it("disables its button while a move is in flight", () => {
    const html = renderToStaticMarkup(<TurnHintBanner hint={hint} busy onAction={vi.fn()} onDismiss={vi.fn()} />);
    expect(html).toMatch(/<button[^>]*class="ygo-turn-hint-action"[^>]*disabled=""/);
  });
});

describe("FirstDuelTips waits for the banner", () => {
  const duel = (turnHintShowing: boolean): any => ({
    ygo: { options: { botDuel: true, assistedMode: true } },
    client: { type: YGOClientType.PLAYER },
    config: { gameMode: "EDITOR" },
    events: { on: vi.fn(), off: vi.fn() },
    turnHintShowing,
  });

  it("hides the tour card while the hint is up", () => {
    expect(renderToStaticMarkup(<FirstDuelTips duel={duel(true)} />)).toBe("");
    expect(renderToStaticMarkup(<FirstDuelTips duel={duel(false)} />)).toContain("Tip 1 of 3");
  });
});
