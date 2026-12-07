import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { animationsReduced, isSlimMode, shouldDrawFrame, SLIM_CLASS, SLIM_FRAME_MS } from "../core/slim-mode";
import { YGOPlayerSettingsAdapter } from "../core/YGOPlayerSettings";
import { rootClassName } from "./root-class";
import { GameSettingsDialog } from "./menus/game-settings/components/game-settings";
import type { YGODuel } from "../core/YGODuel";

/** An in-memory localStorage for the settings adapter. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    key: () => null,
    length: 0,
    data,
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("slim mode setting", () => {
  it("is off by default", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
    expect(settings.getConfigFromPath("slimMode")).toBe(false);
    expect(isSlimMode(settings)).toBe(false);
    expect(animationsReduced(settings)).toBe(false);
  });

  it("persists once turned on, and turns the reduced animations on with it", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
    settings.setVisuals("slim");
    settings.save();
    const reloaded = new YGOPlayerSettingsAdapter({ autoSave: false });
    expect(isSlimMode(reloaded)).toBe(true);
    expect(animationsReduced(reloaded)).toBe(true);
    expect(reloaded.getVisuals()).toBe("slim");
  });

  it("works without storage (private mode, blocked site data)", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
    expect(isSlimMode(settings)).toBe(false);
    settings.setConfigFromPath("slimMode", true);
    expect(() => settings.save()).not.toThrow();
    expect(isSlimMode(settings)).toBe(true);
  });
});

describe("slim mode frame pacing", () => {
  it("draws every frame when off", () => {
    expect(shouldDrawFrame(false, 1000, 999)).toBe(true);
  });

  it("draws every other 60 Hz frame when on", () => {
    let last = 0;
    let drawn = 0;
    for (let i = 1; i <= 60; i++) {
      const now = i * (1000 / 60);
      if (shouldDrawFrame(true, now, last)) { drawn++; last = now; }
    }
    expect(drawn).toBe(30);
    expect(SLIM_FRAME_MS).toBeLessThan(1000 / 30);
  });
});

describe("slim mode root class", () => {
  it("is the one class that marks the player slim", () => {
    expect(rootClassName({ isMobile: false, reduce: false, slim: false })).not.toContain(SLIM_CLASS);
    const slim = rootClassName({ isMobile: false, reduce: true, slim: true });
    expect(slim).toContain(SLIM_CLASS);
    expect(slim).toContain("ygo-reduce-motion");
  });
});

describe("the duel settings' Visuals control", () => {
  function settingsDuel(slim: boolean) {
    vi.stubGlobal("localStorage", memoryStorage());
    const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
    if (slim) settings.setVisuals("slim");
    return {
      settings,
      config: { gameMode: "EDITOR" },
      client: { type: 1 },
      ygo: { options: { botDuel: true, assistedMode: true } },
      events: { on: () => {}, off: () => {}, dispatch: () => {} },
    } as unknown as YGODuel;
  }
  const radio = (html: string, level: string) => html.match(new RegExp(`<input[^>]*id="ygo-setting-visuals-${level}"[^>]*>`))?.[0];

  it("shows the three levels, Full checked by default, and no old checkboxes", () => {
    const html = renderToStaticMarkup(<GameSettingsDialog duel={settingsDuel(false)} />);
    expect(radio(html, "full")).toContain("checked");
    expect(radio(html, "reduced")).not.toContain("checked");
    expect(radio(html, "slim")).not.toContain("checked");
    expect(html).toContain("Reduced animations");
    expect(html).toContain("Slim (lightest)");
    expect(html).not.toContain("ygo-setting-slim-mode");
    expect(html).not.toContain("ygo-setting-reduce-animations");
  });

  it("checks Slim when slim is on", () => {
    const html = renderToStaticMarkup(<GameSettingsDialog duel={settingsDuel(true)} />);
    expect(radio(html, "slim")).toContain("checked");
    expect(radio(html, "full")).not.toContain("checked");
  });

  it("has no \"Always redraw the field\" checkbox", () => {
    const html = renderToStaticMarkup(<GameSettingsDialog duel={settingsDuel(false)} />);
    expect(html).not.toContain("ygo-setting-always-render");
    expect(html).not.toContain("Always redraw");
  });
});
