import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType, YGOPlayerState } from "ygo-core";
import { YGOPerspective } from "../../../core/YGOPerspective";
import { PlayerHUD } from "./PlayerHUD";
import { BotThinking, StatusPill } from "./BotThinking";
import { LOCAL_DECIDING_TEXT, OPPONENT_DECIDING_TEXT } from "../../local-deciding";

function duel() {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const fields = ["slattmyslime", "Soldaat G"].map((name, i) => ({ state: YGOPlayerState.IDLE, player: { name }, lp: 8000 - i * 2000 }));
  return {
    perspective,
    client: { type: YGOClientType.PLAYER },
    isGameActive: true,
    events: { on: vi.fn() },
    ygo: {
      getField: (player: number) => fields[player],
      options: {},
      state: { turn: 2, turnPlayer: 0, turnPriority: 0, phase: "Main Phase 1" },
      events: { on: vi.fn() },
    },
  } as any;
}

describe("PlayerHUD", () => {
  it("shows the hexagon avatar initial, name bar and LP", () => {
    const html = renderToStaticMarkup(<PlayerHUD duel={duel()} player={0} visible />);
    expect(html).toContain("ygo-player-hud ygo-player-0 ygo-player-hud-active-turn");
    expect(html).toMatch(/ygo-player-hud-avatar-inner">S</);
    expect(html).toContain("slattmyslime");
    expect(html).toMatch(/ygo-lp-text">LP<.*ygo-lp-value">8000</);
  });

  it("renders the opponent's plate on the mirrored side", () => {
    const html = renderToStaticMarkup(<PlayerHUD duel={duel()} player={1} visible />);
    expect(html).toContain("ygo-player-hud ygo-player-1");
    expect(html).toMatch(/ygo-player-hud-avatar-inner">S</);
    expect(html).toContain("ygo-lp-value\">6000<");
  });

  it("keeps the bot-thinking live region on the other side's plate only, the pill hidden until it thinks", () => {
    const other = renderToStaticMarkup(<PlayerHUD duel={duel()} player={1} visible />);
    expect(other).toContain('class="ygo-bot-thinking"');
    expect(other).toContain('aria-live="polite"');
    expect(other).not.toContain("Bot is thinking");
    const own = renderToStaticMarkup(<PlayerHUD duel={duel()} player={0} visible />);
    expect(own).not.toContain('data-testid="bot-thinking"');
  });

  it("puts the pill inside the bot's plate, on its name line (the options panel docks under the plate)", () => {
    const html = renderToStaticMarkup(<PlayerHUD duel={duel()} player={1} visible />);
    // Name line = name, then the pill; it sits in the plate's main column, before the LP.
    expect(html).toMatch(/<div class="ygo-player-hud-main"><div class="ygo-player-hud-name-row"><div class="ygo-player-hud-name">Soldaat G <\/div><div class="ygo-bot-thinking"/);
    const main = html.slice(html.indexOf("ygo-player-hud-main"), html.indexOf("ygo-player-hud-lp-anchor"));
    expect(main).toContain("ygo-bot-thinking");
    // Nothing after the plate's row: the plate keeps its height (DESKTOP_HUD_HEIGHT).
    expect(html.slice(html.indexOf("ygo-player-hud-lp-anchor"))).not.toContain("ygo-bot-thinking");
  });
});

describe("BotThinking", () => {
  it("shows the pill (hidden from screen readers) and announces through the live region", () => {
    const html = renderToStaticMarkup(<BotThinking state={{ shown: true, announcement: "Bot is thinking…" }} />);
    expect(html).toMatch(/class="ygo-bot-thinking ygo-bot-thinking-shown" aria-hidden="true"/);
    expect(html).toContain('ygo-bot-thinking-text">Bot is thinking<');
    expect(html).toMatch(/role="status" aria-live="polite" aria-atomic="true">Bot is thinking…</);
  });

  it("keeps the announcement once the pill hides in the same turn (no second read-out)", () => {
    const html = renderToStaticMarkup(<BotThinking state={{ shown: false, announcement: "Bot is thinking…" }} />);
    expect(html).not.toContain("ygo-bot-thinking-text");
    expect(html).toMatch(/aria-live="polite" aria-atomic="true">Bot is thinking…</);
  });

  it("with a label, the same pill says which pile the opponent is viewing (no dots), and announces it", () => {
    const text = "Opponent is looking at their Graveyard";
    const html = renderToStaticMarkup(<BotThinking state={{ shown: true, announcement: text }} label="Viewing their Graveyard" />);
    expect(html).toMatch(/class="ygo-bot-thinking ygo-bot-thinking-shown ygo-zone-viewing" aria-hidden="true" data-testid="zone-viewing"/);
    expect(html).toContain('ygo-bot-thinking-text">Viewing their Graveyard<');
    expect(html).not.toContain("ygo-bot-thinking-dots");
    expect(html).toMatch(/aria-live="polite" aria-atomic="true">Opponent is looking at their Graveyard</);
  });
});

describe("The pill on our plate (item 58)", () => {
  it("our plate carries the same pill, hidden until a decision waits on us, on the name line", () => {
    const own = renderToStaticMarkup(<PlayerHUD duel={duel()} player={0} visible />);
    expect(own).toMatch(/<div class="ygo-player-hud-name-row"><div class="ygo-player-hud-name">slattmyslime <\/div><div class="ygo-bot-thinking" aria-hidden="true" data-testid="local-deciding">/);
    expect(own).not.toMatch(/Thinking|Your choice/);
    const other = renderToStaticMarkup(<PlayerHUD duel={duel()} player={1} visible />);
    expect(other).not.toContain("local-deciding");
  });

  it("'Your choice' is the bot pill with other words: same classes, the three dots, no read-out", () => {
    const html = renderToStaticMarkup(<StatusPill state={{ shown: true, announcement: "" }} text={LOCAL_DECIDING_TEXT} testId="local-deciding" />);
    const bot = renderToStaticMarkup(<BotThinking state={{ shown: true, announcement: "" }} />);
    expect(html).toContain('ygo-bot-thinking-text">Your choice<');
    expect(html.replace(">Your choice<", ">X<").replace("local-deciding", "bot-thinking")).toBe(bot.replace(">Bot is thinking<", ">X<"));
    expect(html).toContain('<span class="ygo-bot-thinking-dots"><span></span><span></span><span></span></span>');
  });

  it("'Opponent is thinking…' uses the same pill and announces once", () => {
    const html = renderToStaticMarkup(<StatusPill state={{ shown: true, announcement: OPPONENT_DECIDING_TEXT }} text={OPPONENT_DECIDING_TEXT} testId="opponent-deciding" />);
    expect(html).toContain('ygo-bot-thinking-text">Opponent is thinking<');
    expect(html).toMatch(/aria-live="polite" aria-atomic="true">Opponent is thinking…</);
  });
});
