import { afterEach, describe, expect, it, vi } from "vitest";
import { YGOPlayerSettingsAdapter } from "./YGOPlayerSettings";
import { animationsReduced, isSlimMode, migrateVisuals, visualsFlags, type VisualsLevel } from "./slim-mode";

const KEY = "ygo_player_settings";

function memoryStorage(initial?: Record<string, unknown>) {
  const data = new Map<string, string>();
  if (initial) data.set(KEY, JSON.stringify(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    data,
  };
}

/** The OS reduced-motion preference, as window.matchMedia reports it. */
function stubOsReducedMotion(on: boolean) {
  vi.stubGlobal("window", { matchMedia: (q: string) => ({ matches: on && q.includes("reduce") }) });
}

function load(saved?: Record<string, unknown>, osReduced = false) {
  const storage = memoryStorage(saved);
  vi.stubGlobal("localStorage", storage);
  stubOsReducedMotion(osReduced);
  return { settings: new YGOPlayerSettingsAdapter({ autoSave: false }), storage };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("Visuals migration from the old checkboxes", () => {
  it("slim only → Slim", () => {
    expect(load({ slimMode: true, reduceAnimations: false }).settings.getVisuals()).toBe("slim");
  });
  it("slim and reduce → Slim", () => {
    expect(load({ slimMode: true, reduceAnimations: true }).settings.getVisuals()).toBe("slim");
  });
  it("reduce only → Reduced", () => {
    expect(load({ slimMode: false, reduceAnimations: true }).settings.getVisuals()).toBe("reduced");
  });
  it("neither → Full, even when the OS asks for less motion (the player chose)", () => {
    expect(load({ slimMode: false, reduceAnimations: false }, true).settings.getVisuals()).toBe("full");
  });
  it("no saved data: Reduced with prefers-reduced-motion, else Full", () => {
    expect(load(undefined, true).settings.getVisuals()).toBe("reduced");
    expect(load(undefined, false).settings.getVisuals()).toBe("full");
    expect(load({ musicVolume: 0.5 }, true).settings.getVisuals()).toBe("reduced");
  });
  it("a saved visuals level wins over the old keys", () => {
    expect(load({ visuals: "full", slimMode: true, reduceAnimations: true }).settings.getVisuals()).toBe("full");
    expect(load({ visuals: "reduced", slimMode: true }).settings.getVisuals()).toBe("reduced");
  });
  it("does not crash on odd saved values", () => {
    expect(migrateVisuals(null, false)).toBe("full");
    expect(migrateVisuals("junk", true)).toBe("reduced");
    expect(load({ visuals: "bogus", slimMode: "yes", reduceAnimations: 1 }).settings.getVisuals()).toBe("full");
  });
});

describe("each Visuals level applies its effects", () => {
  const cases: [VisualsLevel, boolean, boolean][] = [["full", false, false], ["reduced", true, false], ["slim", true, true]];
  for (const [level, reduce, slim] of cases) {
    it(level, () => {
      const { settings } = load();
      const changed = vi.fn();
      settings.events.on("onSettingsChanged", changed);
      settings.setVisuals(level === "full" ? "slim" : "full");
      settings.setVisuals(level);
      expect(changed).toHaveBeenCalled();
      expect(settings.getConfigFromPath("reduceAnimations")).toBe(reduce);
      expect(settings.getConfigFromPath("slimMode")).toBe(slim);
      expect(animationsReduced(settings)).toBe(reduce);
      expect(isSlimMode(settings)).toBe(slim);
      expect(visualsFlags(level)).toEqual({ reduceAnimations: reduce, slimMode: slim });
    });
  }

  it("the migrated level sets the flags on load", () => {
    const { settings } = load({ reduceAnimations: true });
    expect(animationsReduced(settings)).toBe(true);
    expect(isSlimMode(settings)).toBe(false);
  });
});

describe("Visuals persistence", () => {
  it("writes the new key (and flags an older version can read) and reloads it", () => {
    const { settings, storage } = load();
    settings.setVisuals("reduced");
    settings.save();
    const saved = JSON.parse(storage.data.get(KEY)!);
    expect(saved.visuals).toBe("reduced");
    expect(saved.reduceAnimations).toBe(true);
    expect(saved.slimMode).toBe(false);
    expect(new YGOPlayerSettingsAdapter({ autoSave: false }).getVisuals()).toBe("reduced");
  });

  it("setConfigFromPath('visuals') goes through the same mapping", () => {
    const { settings } = load();
    settings.setConfigFromPath("visuals", "slim");
    expect(isSlimMode(settings)).toBe(true);
    expect(animationsReduced(settings)).toBe(true);
  });

  it("ignores an unknown level", () => {
    const { settings } = load();
    settings.setVisuals("turbo" as VisualsLevel);
    expect(settings.getVisuals()).toBe("full");
  });

  it("is safe when localStorage throws", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    stubOsReducedMotion(false);
    const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
    expect(settings.getVisuals()).toBe("full");
    settings.setVisuals("slim");
    expect(() => settings.save()).not.toThrow();
    expect(isSlimMode(settings)).toBe(true);
  });

  it("is safe when matchMedia throws", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("window", { matchMedia: () => { throw new Error("nope"); } });
    expect(new YGOPlayerSettingsAdapter({ autoSave: false }).getVisuals()).toBe("full");
  });
});
