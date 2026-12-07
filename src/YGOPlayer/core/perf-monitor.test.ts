import { describe, expect, it, vi } from "vitest";
import { buildPerfReport, FrameSampler, gpuRenderer, percentile, sceneTextures, SLOW_FOR_MS, SLOW_P95_MS, SlowDuelAdvisor, WINDOW_MS } from "./perf-monitor";
import { perfHudEnabled } from "./render-on-demand";

describe("percentile (nearest rank)", () => {
  it("picks the value at or above the rank", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 0.5)).toBe(50);
    expect(percentile(v, 0.95)).toBe(95);
    expect(percentile(v, 0.99)).toBe(99);
    expect(percentile(v, 1)).toBe(100);
    expect(percentile(v, 0)).toBe(1);
  });
  it("doesn't depend on order, handles one value and none", () => {
    expect(percentile([30, 10, 20], 0.5)).toBe(20);
    expect(percentile([7], 0.99)).toBe(7);
    expect(percentile([], 0.5)).toBeNull();
  });
});

describe("FrameSampler", () => {
  it("frame times over the last 10 s, with fps", () => {
    const s = new FrameSampler();
    let t = 0;
    for (let i = 0; i < 600; i++) { t += 16.7; s.add(t); }
    const f = s.frames(t);
    expect(f.p50).toBeCloseTo(16.7, 1);
    expect(f.p95).toBeCloseTo(16.7, 1);
    expect(f.fps).toBeCloseTo(59.9, 0);
    expect(f.windowS).toBe(WINDOW_MS / 1000);
  });
  it("fps of a duel younger than the window, or with a gap, is the frames' own rate", () => {
    const s = new FrameSampler();
    let t = 0;
    for (let i = 0; i < 180; i++) { t += 16.7; s.add(t); } // 3 s old
    expect(s.frames(t).fps).toBeCloseTo(59.9, 0);
    t += 4000; s.add(t); // a hidden tab
    for (let i = 0; i < 60; i++) { t += 40; s.add(t); }
    expect(s.frames(t, 2000).fps).toBe(25);
    expect(new FrameSampler().frames(0).fps).toBe(0);
  });
  it("old frames leave the window; a hidden tab's gap isn't a frame", () => {
    const s = new FrameSampler();
    let t = 0;
    for (let i = 0; i < 100; i++) { t += 50; s.add(t); } // 5 s of slow frames
    t += 5000; s.add(t); // a hidden tab: a 5 s gap
    for (let i = 0; i < 700; i++) { t += 16; s.add(t); } // 11 s of fast frames
    const f = s.frames(t);
    expect(f.p99).toBe(16);
  });
  it("the last second alone (the advisor's view)", () => {
    const s = new FrameSampler();
    let t = 0;
    for (let i = 0; i < 300; i++) { t += 16; s.add(t); }
    for (let i = 0; i < 25; i++) { t += 40; s.add(t); }
    expect(s.frames(t, 1000).p95).toBe(40);
    expect(s.frames(t).p50).toBe(16);
  });
  it("long tasks in the window", () => {
    const s = new FrameSampler();
    s.addLongTask(100, 60);
    s.addLongTask(200, 250);
    s.add(1000);
    expect(s.longTaskSummary(1000)).toMatchObject({ count: 2, totalMs: 310, maxMs: 250 });
    s.add(100 + WINDOW_MS + 150);
    expect(s.longTaskSummary(100 + WINDOW_MS + 150).count).toBe(0);
  });
  it("observes long tasks where the browser has them, and stops", () => {
    const disconnect = vi.fn();
    let cb: ((l: { getEntries(): Array<{ startTime: number; duration: number }> }) => void) | null = null;
    class Observer { constructor(c: typeof cb) { cb = c; } observe() {} disconnect() { disconnect(); } }
    const s = new FrameSampler();
    s.observeLongTasks(Observer);
    cb!({ getEntries: () => [{ startTime: 10, duration: 80 }] });
    s.add(20);
    expect(s.longTaskSummary(20).count).toBe(1);
    s.stop();
    expect(disconnect).toHaveBeenCalled();
    expect(() => new FrameSampler().observeLongTasks(undefined)).not.toThrow();
  });
});

describe("the perf report", () => {
  const input = () => ({
    frames: { fps: 60, p50: 16.7, p95: 18, p99: 30, frames: 600, windowS: 10 },
    longTasks: { count: 1, totalMs: 60, maxMs: 60, perMin: 6 },
    gl: { calls: 104, triangles: 10644, textures: 48, geometries: 260, programs: 10, textureMB: 48.5 },
    heapMB: 52.1, dpr: 2, canvas: { width: 2880, height: 1800, cssWidth: 1440, cssHeight: 900 },
    visuals: "full", renderMode: "auto", renderStats: { frames: 10, skipped: 5, ticks: 15 },
    gpu: "ANGLE (Apple M3 Pro)", userAgent: "UA", platform: "MacIntel", cores: 12, deviceMemoryGB: 8, now: new Date("2026-12-07T07:00:00Z"),
  });
  it("has the shape Ivo pastes back", () => {
    const r = buildPerfReport(input());
    expect(Object.keys(r)).toEqual(["v", "at", "device", "visuals", "renderMode", "frameMs", "fps", "frames", "windowS", "longTasks", "gl", "heapMB", "renderStats"]);
    expect(r.device).toEqual({ userAgent: "UA", platform: "MacIntel", cores: 12, deviceMemoryGB: 8, gpu: "ANGLE (Apple M3 Pro)", dpr: 2, canvas: { width: 2880, height: 1800, cssWidth: 1440, cssHeight: 900 } });
    expect(r.frameMs).toEqual({ p50: 16.7, p95: 18, p99: 30 });
    expect(r.at).toBe("2026-12-07T07:00:00.000Z");
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
  it("leaves out what the browser doesn't say", () => {
    const r = buildPerfReport({ ...input(), gpu: null, heapMB: null, platform: undefined, cores: undefined, deviceMemoryGB: undefined });
    expect(r.device.gpu).toBeNull();
    expect(r.heapMB).toBeNull();
    expect(r.device.cores).toBeNull();
  });
  it("the GPU name only through WEBGL_debug_renderer_info", () => {
    expect(gpuRenderer({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 37446 }), getParameter: (p) => (p === 37446 ? "GPU X" : null) })).toBe("GPU X");
    expect(gpuRenderer({ getExtension: () => null, getParameter: () => "x" })).toBeNull();
    expect(gpuRenderer(null)).toBeNull();
  });
  it("texture memory: each texture once, RGBA with mipmaps", () => {
    const tex = { uuid: "a", isTexture: true, image: { width: 1024, height: 1024 } };
    const flat = { uuid: "b", isTexture: true, image: { width: 512, height: 512 }, generateMipmaps: false };
    const root = { material: { map: tex }, children: [{ material: [{ map: tex }, { uniforms: { t: { value: flat } } }], children: [] }] };
    expect(sceneTextures([root])).toEqual({ count: 2, mb: Math.round(((1024 * 1024 * 4 * 4) / 3 / 1048576 + 1) * 10) / 10 });
  });
});

describe("the ?perf=1 switch", () => {
  it("is off unless the page asks for it", () => {
    expect(perfHudEnabled("")).toBe(false);
    expect(perfHudEnabled("?perf=0")).toBe(false);
    expect(perfHudEnabled("?perf=1")).toBe(true);
    expect(perfHudEnabled("?x=2&perf=true")).toBe(true);
  });
});

describe("SlowDuelAdvisor", () => {
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
  /** Looks once a second with `p95` from `from` for `secs` seconds; returns the first time it said "show". */
  const run = (a: SlowDuelAdvisor, p95: number | null, secs: number, from = 0, visuals = "full") => {
    for (let s = 0; s <= secs; s++) if (a.update(from + s * 1000, p95, visuals)) return from + s * 1000;
    return null;
  };

  it(`shows after p95 > ${SLOW_P95_MS} ms for ${SLOW_FOR_MS / 1000} s without a break`, () => {
    const a = new SlowDuelAdvisor(memory());
    expect(run(a, 30, 4)).toBeNull();
    expect(a.update(5000, 30, "full")).toBe(true);
  });
  it("a fast second starts the 5 s again; at the threshold is not slow", () => {
    const a = new SlowDuelAdvisor(memory());
    run(a, 30, 3);
    expect(a.update(4000, 20, "full")).toBe(false);
    expect(run(a, 30, 4, 5000)).toBeNull();
    expect(run(new SlowDuelAdvisor(memory()), SLOW_P95_MS, 10)).toBeNull();
  });
  it("never while Slim, or while the tab is hidden", () => {
    expect(run(new SlowDuelAdvisor(memory()), 50, 10, 0, "slim")).toBeNull();
    const a = new SlowDuelAdvisor(memory());
    for (let s = 0; s <= 10; s++) expect(a.update(s * 1000, 50, "full", true)).toBe(false);
  });
  it("at most once a duel", () => {
    const a = new SlowDuelAdvisor(memory());
    expect(run(a, 40, 6)).not.toBeNull();
    expect(run(a, 40, 20, 10_000)).toBeNull();
  });
  it("'Not now' snoozes it for the session (the next duel's advisor too)", () => {
    const store = memory();
    const a = new SlowDuelAdvisor(store);
    a.snooze();
    expect(run(a, 40, 10)).toBeNull();
    expect(run(new SlowDuelAdvisor(store), 40, 10)).toBeNull();
    // Without storage the snooze still holds for this duel.
    const b = new SlowDuelAdvisor({ getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    b.snooze();
    expect(run(b, 40, 10)).toBeNull();
  });
  it("only suggests: it has no way to change the Visuals level", () => {
    const a = new SlowDuelAdvisor(memory()) as unknown as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(Object.getPrototypeOf(a))) expect(key).not.toMatch(/visual|slim|setting/i);
  });
});
