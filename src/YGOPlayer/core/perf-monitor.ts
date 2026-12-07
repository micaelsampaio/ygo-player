/**
 * Duel performance, measured in the player itself (item 33):
 *  - FrameSampler: the animation loop's frame times (every tick of YGODuel's loop) and the
 *    browser's long tasks, kept for the last WINDOW_MS;
 *  - buildPerfReport: the numbers the hidden perf HUD shows (?perf=1, perfHudEnabled in
 *    render-on-demand.ts) and its "Copy report" JSON. Nothing is ever sent anywhere;
 *  - SlowDuelAdvisor: when frames stay slow, suggests the Slim Visuals level. It only
 *    suggests: the level changes when the player clicks "Switch to Slim".
 */
import type { VisualsLevel } from "./slim-mode";

/** How far back the HUD's numbers look. */
export const WINDOW_MS = 10_000;
/** Longer gaps (a hidden tab, a debugger pause) are not frames. */
const MAX_FRAME_MS = 1000;

/** The p-th percentile (0..1, nearest rank) of `values`; null for none. */
export function percentile(values: readonly number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(Math.min(1, Math.max(0, p)) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

export interface FrameSummary {
  /** Frames per second over the frames in the window (their own time, so not low on a young duel). */
  fps: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  frames: number;
  windowS: number;
}

export interface LongTaskSummary {
  count: number;
  totalMs: number;
  maxMs: number;
  perMin: number;
}

type LongTaskObserver = { disconnect(): void };

/** Frame times and long tasks of the last WINDOW_MS. */
export class FrameSampler {
  private times: number[] = [];
  private deltas: number[] = [];
  private last: number | null = null;
  private longTasks: Array<{ t: number; d: number }> = [];
  private observer: LongTaskObserver | null = null;

  constructor(private readonly windowMs = WINDOW_MS) {}

  /** One tick of the animation loop at `now` (ms). */
  add(now: number) {
    if (this.last !== null) {
      const dt = now - this.last;
      if (dt > 0 && dt <= MAX_FRAME_MS) {
        this.times.push(now);
        this.deltas.push(dt);
      }
    }
    this.last = now;
    this.trim(now);
  }

  addLongTask(start: number, duration: number) {
    this.longTasks.push({ t: start, d: duration });
  }

  /** Listens to the browser's long tasks where it reports them (Chromium). */
  observeLongTasks(Observer: unknown = (globalThis as { PerformanceObserver?: unknown }).PerformanceObserver) {
    if (this.observer || typeof Observer !== "function") return;
    try {
      const Ctor = Observer as new (cb: (list: { getEntries(): Array<{ startTime: number; duration: number }> }) => void) => LongTaskObserver & { observe(o: unknown): void };
      const observer = new Ctor((list) => { for (const e of list.getEntries()) this.addLongTask(e.startTime, e.duration); });
      observer.observe({ type: "longtask", buffered: false });
      this.observer = observer;
    } catch {
      this.observer = null;
    }
  }

  stop() {
    this.observer?.disconnect();
    this.observer = null;
  }

  private trim(now: number) {
    const from = now - this.windowMs;
    let i = 0;
    while (i < this.times.length && this.times[i] < from) i++;
    if (i) { this.times.splice(0, i); this.deltas.splice(0, i); }
    let j = 0;
    while (j < this.longTasks.length && this.longTasks[j].t < from) j++;
    if (j) this.longTasks.splice(0, j);
  }

  /** Frame times over the last `ms` (all of the window by default). */
  frames(now: number, ms = this.windowMs): FrameSummary {
    this.trim(now);
    const from = now - ms;
    const deltas: number[] = [];
    for (let i = 0; i < this.times.length; i++) if (this.times[i] >= from) deltas.push(this.deltas[i]);
    const span = Math.min(ms, this.windowMs) / 1000;
    const round = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
    // Per second of the frames themselves, not of the window: a duel a few seconds old, or a
    // window with a hidden tab's gap in it, would otherwise read as a low fps.
    const covered = deltas.reduce((sum, d) => sum + d, 0);
    return {
      fps: covered > 0 ? Math.round((deltas.length * 1000 / covered) * 10) / 10 : 0,
      p50: round(percentile(deltas, 0.5)),
      p95: round(percentile(deltas, 0.95)),
      p99: round(percentile(deltas, 0.99)),
      frames: deltas.length,
      windowS: span,
    };
  }

  longTaskSummary(now: number): LongTaskSummary {
    this.trim(now);
    const total = this.longTasks.reduce((s, e) => s + e.d, 0);
    return {
      count: this.longTasks.length,
      totalMs: Math.round(total),
      maxMs: Math.round(this.longTasks.reduce((m, e) => Math.max(m, e.d), 0)),
      perMin: Math.round((this.longTasks.length / (this.windowMs / 60_000)) * 10) / 10,
    };
  }
}

export interface PerfReportInput {
  frames: FrameSummary;
  longTasks: LongTaskSummary;
  gl: { calls: number; triangles: number; textures: number; geometries: number; programs?: number; textureMB: number | null };
  heapMB: number | null;
  dpr: number;
  canvas: { width: number; height: number; cssWidth: number; cssHeight: number };
  visuals: VisualsLevel | string;
  renderMode: string;
  renderStats?: { frames: number; skipped: number; ticks: number };
  gpu: string | null;
  userAgent: string;
  platform?: string;
  cores?: number;
  deviceMemoryGB?: number;
  now?: Date;
}

export const PERF_REPORT_VERSION = 1;

/** The "Copy report" JSON: what the HUD shows, plus the device. */
export function buildPerfReport(input: PerfReportInput) {
  return {
    v: PERF_REPORT_VERSION,
    at: (input.now ?? new Date()).toISOString(),
    device: {
      userAgent: input.userAgent,
      platform: input.platform ?? null,
      cores: input.cores ?? null,
      deviceMemoryGB: input.deviceMemoryGB ?? null,
      gpu: input.gpu,
      dpr: input.dpr,
      canvas: input.canvas,
    },
    visuals: input.visuals,
    renderMode: input.renderMode,
    frameMs: { p50: input.frames.p50, p95: input.frames.p95, p99: input.frames.p99 },
    fps: input.frames.fps,
    frames: input.frames.frames,
    windowS: input.frames.windowS,
    longTasks: input.longTasks,
    gl: input.gl,
    heapMB: input.heapMB,
    renderStats: input.renderStats ?? null,
  };
}

export type PerfReport = ReturnType<typeof buildPerfReport>;

/** The GPU's name, where the browser tells it (WEBGL_debug_renderer_info). */
export function gpuRenderer(gl: { getExtension(name: string): unknown; getParameter(p: number): unknown } | null | undefined): string | null {
  if (!gl) return null;
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info") as { UNMASKED_RENDERER_WEBGL: number } | null;
    if (!ext) return null;
    const name = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

type TextureLike = { uuid: string; isTexture?: boolean; image?: { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | null; generateMipmaps?: boolean };
type ObjectLike = { material?: unknown; children: ObjectLike[] };

/** Textures used by the scene's materials and their estimated GPU memory (RGBA, mipmaps). */
export function sceneTextures(roots: readonly (ObjectLike | null | undefined)[]): { count: number; mb: number } {
  const seen = new Map<string, TextureLike>();
  const take = (t: unknown) => {
    const tex = t as TextureLike | null | undefined;
    if (tex && tex.isTexture && !seen.has(tex.uuid)) seen.set(tex.uuid, tex);
  };
  const visit = (o: ObjectLike) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats as Array<Record<string, unknown>>) {
      for (const key of ["map", "alphaMap", "emissiveMap", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "lightMap", "envMap"]) take(m[key]);
      const uniforms = m.uniforms as Record<string, { value?: unknown }> | undefined;
      if (uniforms) for (const u of Object.values(uniforms)) take(u?.value);
    }
    for (const c of o.children) visit(c);
  };
  for (const root of roots) if (root) visit(root);
  let bytes = 0;
  for (const t of seen.values()) {
    const w = t.image?.width ?? t.image?.videoWidth ?? 0;
    const h = t.image?.height ?? t.image?.videoHeight ?? 0;
    bytes += w * h * 4 * (t.generateMipmaps === false ? 1 : 4 / 3);
  }
  return { count: seen.size, mb: Math.round((bytes / 1048576) * 10) / 10 };
}

/** When the suggestion appears: p95 above this ... */
export const SLOW_P95_MS = 25;
/** ... for this long without a break. */
export const SLOW_FOR_MS = 5000;
/** How often the advisor looks (each look judges the last second). */
export const SLOW_CHECK_MS = 1000;
const SNOOZE_KEY = "ygo-player:slow-duel-snoozed";

type SessionStore = Pick<Storage, "getItem" | "setItem">;

function sessionStore(): SessionStore | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * Suggests Visuals: Slim when the duel stays slow: p95 frame time over SLOW_P95_MS for
 * SLOW_FOR_MS. At most once a duel (an advisor per duel), never while the level is already
 * Slim, never after "Not now" in this browser session. It never changes the setting: that is
 * the caller's "Switch to Slim" click.
 */
export class SlowDuelAdvisor {
  private slowSince: number | null = null;
  private shown = false;
  private memorySnooze = false;

  constructor(private readonly storage: SessionStore | undefined = sessionStore()) {}

  get snoozed(): boolean {
    if (this.memorySnooze) return true;
    try {
      return this.storage?.getItem(SNOOZE_KEY) === "1";
    } catch {
      return false;
    }
  }

  /**
   * One look at `now`, with the last second's p95 frame time. True when the suggestion should
   * show now (it then stays shown until accepted or dismissed: no second time this duel).
   */
  update(now: number, p95: number | null, visuals: VisualsLevel | string, hidden = false): boolean {
    if (this.shown || visuals === "slim" || this.snoozed) return false;
    if (hidden || p95 === null || p95 <= SLOW_P95_MS) {
      this.slowSince = null;
      return false;
    }
    if (this.slowSince === null) this.slowSince = now;
    if (now - this.slowSince >= SLOW_FOR_MS) {
      this.shown = true;
      return true;
    }
    return false;
  }

  /** "Not now": not again in this browser session. */
  snooze() {
    this.memorySnooze = true;
    try {
      this.storage?.setItem(SNOOZE_KEY, "1");
    } catch {
      /* private mode: this duel's advisor remembers it anyway */
    }
  }
}
