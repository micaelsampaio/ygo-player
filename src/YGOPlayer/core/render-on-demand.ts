/**
 * Render on demand: the 3D field is drawn only when something on it can have
 * changed, instead of every display frame. A still board cost ~800 WebGL draw
 * calls a frame at 60 fps (item 26/29 profile: 11-17% of the main thread at
 * 1x CPU, ~90% at 6x) for pixels that never changed.
 *
 * Each animation-loop tick still runs every entity's update (animations keep
 * their timing). Then a frame is drawn when any of these holds:
 *  - the scene's state changed since the last tick (SceneSignature: every
 *    visible object's transform and visibility, its geometry and material
 *    state, shader uniforms, texture versions, lights, the camera, the
 *    canvas size, the overlay / post-fx flags), plus TAIL_FRAMES after it;
 *  - a render was requested (requestRender: UI events, pointer input, server
 *    messages, resize, settings), plus TAIL_FRAMES;
 *  - the duel is playing commands (its animations);
 *  - a visible material animates on the clock (face-down card shimmer,
 *    braziers, holo tiles): then at AMBIENT_FPS while nothing else changes.
 *
 * Safe mode "always render" brings back the old loop (a frame every tick):
 * only `?render=always` in the page URL, a hidden support / debug fallback read
 * in renderMode() only. (The old "Always redraw the field" setting is gone, item
 * 32; a stored `alwaysRender` is ignored.)
 */
import * as THREE from "three";

/**
 * Marks a material whose opacity pulses on the clock (an entity or timer sets it every few ms):
 * its pulse is drawn at AMBIENT_FPS instead of making every step a change.
 */
export function markClockOpacity(material: { userData: Record<string, unknown> }) {
  material.userData.clockOpacity = true;
}

/** Frames drawn after the last change or request (the change itself and one more). */
export const TAIL_FRAMES = 2;
/** Frame rate while only clock-driven materials animate. */
export const AMBIENT_FPS = 20;
const AMBIENT_FRAME_MS = 1000 / AMBIENT_FPS - 2;

export type RenderMode = "auto" | "always";

function currentSearch(): string {
  try {
    return typeof location !== "undefined" ? location.search : "";
  } catch {
    return "";
  }
}

/** The one place the render mode is decided: `?render=always` forces the old loop; anything else is "auto". */
export function renderMode(search: string = currentSearch()): RenderMode {
  let param: string | null = null;
  try {
    param = new URLSearchParams(search).get("render");
  } catch {
    param = null;
  }
  return param === "always" ? "always" : "auto";
}

/** The hidden perf HUD (core/perf-monitor.ts, ui/components/perf): `?perf=1` in the page URL. Read here only. */
export function perfHudEnabled(search: string = currentSearch()): boolean {
  try {
    const value = new URLSearchParams(search).get("perf");
    return value === "1" || value === "true";
  } catch {
    return false;
  }
}

export interface RenderStats {
  /** Ticks of the animation loop seen. */
  ticks: number;
  /** Frames drawn. */
  frames: number;
  /** Ticks without a frame. */
  skipped: number;
  /** requestRender calls, all reasons. */
  requests: number;
  /** requestRender calls by reason. */
  reasons: Record<string, number>;
  /** Frames drawn because the scene's state changed. */
  changes: number;
  /** Frames drawn only for clock-driven materials. */
  ambient: number;
  /** Frames drawn without a check (the safe mode, a playing command). */
  forced: number;
}

type Uniforms = Record<string, { value: unknown }>;

/**
 * A flat list of numbers describing what the renderer would draw. Two equal
 * lists draw the same pixels (as far as this player's scene goes); the
 * previous list is kept to compare against.
 */
export class SceneSignature {
  private prev = new Float64Array(4096);
  private cur = new Float64Array(4096);
  private prevLength = -1;
  private n = 0;
  private changed = false;
  /** A visible material reads the shared clock (it animates by itself). */
  public ambient = false;

  constructor(private readonly clock: { value: number } | null = null) {}

  private push(v: number) {
    if (this.n === this.cur.length) {
      const grown = new Float64Array(this.cur.length * 2);
      grown.set(this.cur);
      this.cur = grown;
    }
    const value = Number.isFinite(v) ? v : -1;
    if (!this.changed && (this.n >= this.prevLength || this.prev[this.n] !== value)) this.changed = true;
    this.cur[this.n++] = value;
  }

  private pushTexture(t: THREE.Texture | null | undefined) {
    if (!t) { this.push(0); return; }
    this.push(t.id);
    this.push(t.version);
  }

  private pushUniformValue(value: unknown) {
    if (typeof value === "number") { this.push(value); return; }
    if (typeof value === "boolean") { this.push(value ? 1 : 0); return; }
    if (!value || typeof value !== "object") { this.push(0); return; }
    const v = value as Record<string, unknown>;
    if (v.isTexture) { this.pushTexture(value as THREE.Texture); return; }
    if (v.isColor) { const c = value as THREE.Color; this.push(c.r); this.push(c.g); this.push(c.b); return; }
    if (typeof v.x === "number") {
      this.push(v.x as number);
      if (typeof v.y === "number") this.push(v.y as number);
      if (typeof v.z === "number") this.push(v.z as number);
      if (typeof v.w === "number") this.push(v.w as number);
      return;
    }
    if (Array.isArray(value)) { this.push(value.length); for (const item of value) if (typeof item === "number") this.push(item); return; }
    if (v.elements && (v.elements as ArrayLike<number>).length) { const el = v.elements as ArrayLike<number>; for (let i = 0; i < el.length; i++) this.push(el[i]); return; }
    this.push(0);
  }

  private pushUniforms(uniforms: Uniforms | undefined, skipOpacity = false) {
    if (!uniforms) return;
    for (const key in uniforms) {
      const u = uniforms[key];
      if (!u) continue;
      if (skipOpacity && key === "uOpacity") continue;
      if (this.clock && u === this.clock) { this.ambient = true; continue; }
      this.pushUniformValue(u.value);
    }
  }

  private pushMaterial(m: THREE.Material) {
    const mat = m as THREE.Material & {
      color?: THREE.Color; emissive?: THREE.Color; emissiveIntensity?: number; map?: THREE.Texture | null;
      alphaMap?: THREE.Texture | null; emissiveMap?: THREE.Texture | null; uniforms?: Uniforms;
    };
    const flags = mat.userData as { usesClock?: boolean; clockOpacity?: boolean } | undefined;
    // A pulse driven by the clock (assist highlights): drawn at the ambient rate, not every step.
    const clockOpacity = !!flags?.clockOpacity;
    if (clockOpacity) this.ambient = true;
    this.push(mat.id);
    this.push(mat.version);
    this.push(mat.visible ? 1 : 0);
    if (!clockOpacity) this.push(mat.opacity);
    this.push(mat.transparent ? 1 : 0);
    if (mat.color) { this.push(mat.color.r); this.push(mat.color.g); this.push(mat.color.b); }
    if (mat.emissive) { this.push(mat.emissive.r); this.push(mat.emissive.g); this.push(mat.emissive.b); this.push(mat.emissiveIntensity ?? 1); }
    if ("map" in mat) this.pushTexture(mat.map);
    if ("alphaMap" in mat) this.pushTexture(mat.alphaMap);
    if ("emissiveMap" in mat) this.pushTexture(mat.emissiveMap);
    this.pushUniforms(mat.uniforms, clockOpacity);
    if (flags?.usesClock) this.ambient = true;
  }

  private pushObject(o: THREE.Object3D) {
    this.push(o.id);
    this.push(o.visible ? 1 : 0);
    if (!o.visible) return;
    // Off the camera's layers (a pile's hidden cards): changes there draw nothing. A card an
    // expanded pile draws as an instance (game/pile-stack.ts) is off the layer but still shows.
    this.push(o.layers.mask);
    if (o.layers.mask !== 0 && !(o.layers.mask & 1) && !o.userData.drawnInstanced) return;
    const p = o.position, q = o.quaternion, s = o.scale;
    this.push(p.x); this.push(p.y); this.push(p.z);
    this.push(q.x); this.push(q.y); this.push(q.z); this.push(q.w);
    this.push(s.x); this.push(s.y); this.push(s.z);
    this.push(o.renderOrder);
    const drawable = o as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[]; count?: number; morphTargetInfluences?: number[] };
    if (drawable.geometry) {
      const g = drawable.geometry;
      this.push(g.id);
      this.push(g.drawRange.start); this.push(g.drawRange.count);
      if (g.index) this.push(g.index.version);
      for (const key in g.attributes) this.push((g.attributes[key] as THREE.BufferAttribute).version ?? 0);
    }
    if (typeof drawable.count === "number") this.push(drawable.count);
    if (drawable.morphTargetInfluences) for (const w of drawable.morphTargetInfluences) this.push(w);
    const material = drawable.material;
    if (Array.isArray(material)) material.forEach((m) => this.pushMaterial(m));
    else if (material) this.pushMaterial(material);
    const light = o as THREE.Light;
    if (light.isLight) { this.push(light.intensity); this.push(light.color.r); this.push(light.color.g); this.push(light.color.b); }
    this.push(o.children.length);
    for (const child of o.children) this.pushObject(child);
  }

  /** Records the scene as it stands; true when it differs from the last capture. */
  capture(scenes: readonly (THREE.Object3D | null | undefined)[], camera: THREE.Camera | null | undefined, extra: readonly number[] = []): boolean {
    this.n = 0;
    this.changed = false;
    this.ambient = false;
    for (const scene of scenes) {
      if (!scene) { this.push(0); continue; }
      const background = (scene as THREE.Scene).background;
      if (background && (background as THREE.Color).isColor) this.pushUniformValue(background);
      else if (background) this.pushTexture(background as THREE.Texture);
      this.pushObject(scene);
    }
    if (camera) {
      const c = camera as THREE.PerspectiveCamera;
      this.push(c.position.x); this.push(c.position.y); this.push(c.position.z);
      this.push(c.quaternion.x); this.push(c.quaternion.y); this.push(c.quaternion.z); this.push(c.quaternion.w);
      this.push(c.fov ?? 0); this.push(c.zoom ?? 1); this.push(c.aspect ?? 0);
    }
    for (const v of extra) this.push(v);
    if (this.n !== this.prevLength) this.changed = true;
    const swap = this.prev;
    this.prev = this.cur;
    this.cur = swap;
    this.prevLength = this.n;
    return this.changed;
  }

  /** Numbers in the last capture (for tests and stats). */
  get size(): number {
    return this.prevLength;
  }
}

export interface RenderFrameInput {
  /** The safe mode: draw every tick. */
  always: boolean;
  /** The duel is playing commands (its animations run). */
  busy: boolean;
  scenes: readonly (THREE.Object3D | null | undefined)[];
  camera: THREE.Camera | null | undefined;
  /** Other state that changes pixels: canvas size, overlay / post-fx flags. */
  extra?: readonly number[];
}

/** Decides, tick by tick, whether a frame is drawn. */
export class RenderScheduler {
  public readonly stats: RenderStats = { ticks: 0, frames: 0, skipped: 0, requests: 0, reasons: {}, changes: 0, ambient: 0, forced: 0 };
  private pending = TAIL_FRAMES;
  private lastDrawAt = -Infinity;
  private readonly signature: SceneSignature;

  constructor(clock: { value: number } | null = null) {
    this.signature = new SceneSignature(clock);
  }

  /** Something will change pixels (or may have): the next TAIL_FRAMES ticks draw. */
  requestRender(reason = "other") {
    this.pending = Math.max(this.pending, TAIL_FRAMES);
    this.stats.requests++;
    this.stats.reasons[reason] = (this.stats.reasons[reason] ?? 0) + 1;
  }

  /** Whether this tick draws a frame (and counts it). */
  shouldDraw(now: number, input: RenderFrameInput): boolean {
    this.stats.ticks++;
    let draw = input.always || input.busy;
    if (draw) {
      // A frame is drawn anyway (the safe mode, a playing command): no check this tick. The
      // first check after it compares against an older state and so draws its tail too.
      this.stats.frames++;
      this.stats.forced++;
      this.lastDrawAt = now;
      return true;
    }
    // Captured every tick otherwise, so the next comparison is against the latest state.
    const changed = this.signature.capture(input.scenes, input.camera, input.extra);
    if (changed) {
      this.pending = Math.max(this.pending, TAIL_FRAMES);
    }
    if (this.pending > 0) {
      this.pending--;
      if (changed) this.stats.changes++;
      draw = true;
    }
    if (!draw && this.signature.ambient && now - this.lastDrawAt >= AMBIENT_FRAME_MS) {
      this.stats.ambient++;
      draw = true;
    }
    if (draw) {
      this.stats.frames++;
      this.lastDrawAt = now;
    } else {
      this.stats.skipped++;
    }
    return draw;
  }
}

/** The duel's UI events that may go with a change on screen: each asks for a frame (a safety net on top of the scene check). */
export const RENDER_REQUEST_EVENTS = [
  "render-ui", "commands-process-completed", "logs-updated",
  "set-ui-action", "clear-ui-action", "set-ui-menu", "toggle-ui-menu", "close-ui-menu", "set-ui-menu-visibility",
  "update-game-ui-config", "enable-game-actions", "disable-game-actions",
  "set-selected-card", "on-card-mouse-down", "on-card-mouse-up",
  "duel-update-player-life-points", "battle-impact", "card-activated", "attack-aim",
  "assist-options", "assist-refresh", "assist-choice-start", "assist-choice-done", "turn-hint", "hand-drag-state",
] as const;

type Bus = { on(event: never, listener: never): void; off(event: never, listener: never): void };

/** Subscribes `request` to RENDER_REQUEST_EVENTS on the duel's event bus; returns the unsubscribe. */
export function bindRenderRequests(events: Bus, request: (reason: string) => void): () => void {
  const offs = RENDER_REQUEST_EVENTS.map((name) => {
    const listener = () => request(name);
    (events.on as (e: string, l: () => void) => void)(name, listener);
    return () => (events.off as (e: string, l: () => void) => void)(name, listener);
  });
  return () => offs.forEach((off) => off());
}

/** Pointer and wheel input on the canvas asks for a frame (hover, drag, zoom); returns the unsubscribe. */
export function bindInputRequests(target: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null | undefined, request: (reason: string) => void): () => void {
  if (!target) return () => {};
  const names = ["pointermove", "pointerdown", "pointerup", "wheel", "touchmove"] as const;
  const listener = (e: Event) => request(`input:${e.type}`);
  names.forEach((name) => target.addEventListener(name, listener, { passive: true } as AddEventListenerOptions));
  return () => names.forEach((name) => target.removeEventListener(name, listener));
}
