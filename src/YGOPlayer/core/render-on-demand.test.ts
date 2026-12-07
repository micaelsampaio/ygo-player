import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { EventBus } from "../scripts/event-bus";
import type { YGODuelUIEvents } from "./YGODuelUIEvents";
import {
  AMBIENT_FPS, bindInputRequests, markClockOpacity, bindRenderRequests, RENDER_REQUEST_EVENTS, RenderScheduler, renderMode, TAIL_FRAMES,
} from "./render-on-demand";
import { CardTransparentOverlay } from "../game/materials/game-card-material";
import { YGOPlayerSettingsAdapter } from "./YGOPlayerSettings";

/** A small board: a field plane, a card, a zone highlight, a phase coin with a texture, a light. */
function board() {
  const clock = { value: 0 };
  const scene = new THREE.Scene();
  const overlay = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
  camera.position.set(0, 20, 10);
  const field = new THREE.Mesh(new THREE.PlaneGeometry(36, 25), new THREE.MeshBasicMaterial({ color: 0x228822 }));
  const card = new THREE.Mesh(new THREE.PlaneGeometry(2, 3), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  const highlight = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.2), new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.5 }));
  highlight.visible = false;
  const coinTexture = new THREE.Texture();
  const coin = new THREE.Mesh(new THREE.CircleGeometry(1), new THREE.MeshBasicMaterial({ map: coinTexture }));
  const light = new THREE.DirectionalLight(0xffffff, 3);
  scene.add(field, card, highlight, coin, light);
  const size = { w: 1440, h: 900 };
  const flags = { overlay: 0 };
  const scheduler = new RenderScheduler(clock);
  let now = 0;
  const tick = (opts: { always?: boolean; busy?: boolean } = {}) => {
    now += 1000 / 60;
    return scheduler.shouldDraw(now, { always: !!opts.always, busy: !!opts.busy, scenes: [scene, overlay], camera, extra: [size.w, size.h, flags.overlay] });
  };
  /** Ticks until the board is still (the start and any tail frames are drawn). */
  const settle = () => { for (let i = 0; i < 10; i++) tick(); };
  /** Frames drawn over `n` ticks. */
  const framesOver = (n: number, opts?: { always?: boolean; busy?: boolean }) => { let f = 0; for (let i = 0; i < n; i++) if (tick(opts)) f++; return f; };
  return { clock, scene, overlay, camera, field, card, highlight, coin, coinTexture, light, size, flags, scheduler, tick, settle, framesOver };
}

describe("render on demand", () => {
  it("draws the first frames, then nothing while the board is still", () => {
    const b = board();
    expect(b.tick()).toBe(true);
    b.settle();
    expect(b.framesOver(120)).toBe(0);
    expect(b.scheduler.stats.skipped).toBeGreaterThanOrEqual(120);
  });

  it("the safe mode (always) draws every tick", () => {
    const b = board();
    b.settle();
    expect(b.framesOver(60, { always: true })).toBe(60);
  });

  it("draws every tick while the duel plays commands", () => {
    const b = board();
    b.settle();
    expect(b.framesOver(30, { busy: true })).toBe(30);
  });

  // Each change a duel event makes on the board, and the frames it gets.
  const changes: Array<[string, (b: ReturnType<typeof board>) => void]> = [
    ["card move / animation step", (b) => { b.card.position.x += 0.1; }],
    ["card flip (rotation)", (b) => { b.card.rotation.y += 0.2; }],
    ["card scale pulse", (b) => { b.card.scale.setScalar(1.05); }],
    ["hover (material colour)", (b) => { (b.card.material as THREE.MeshStandardMaterial).color.set(0xffeeaa); }],
    ["hover glow (emissive)", (b) => { (b.card.material as THREE.MeshStandardMaterial).emissive.set(0x333300); }],
    ["selection / highlight shown", (b) => { b.highlight.visible = true; }],
    ["highlight fades (opacity)", (b) => { b.highlight.visible = true; b.tick(); b.settle(); (b.highlight.material as THREE.MeshBasicMaterial).opacity = 0.2; }],
    ["prompt: zone highlights added", (b) => { b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 3), new THREE.MeshBasicMaterial())); }],
    ["zoom / camera move", (b) => { b.camera.position.z -= 1; }],
    ["camera zoom (fov)", (b) => { b.camera.fov = 60; }],
    ["resize (canvas size)", (b) => { b.size.w = 1280; }],
    ["resize (aspect)", (b) => { b.camera.aspect = 4 / 3; }],
    ["theme change (field replaced)", (b) => { b.scene.remove(b.field); b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(36, 25), new THREE.MeshBasicMaterial({ color: 0x000022 }))); }],
    ["theme light", (b) => { b.light.intensity = 1.5; }],
    ["reconnect / undo (board rebuilt: a card removed)", (b) => { b.scene.remove(b.card); }],
    ["undo / restore (cards back in place)", (b) => { b.card.position.set(5, 0, 1); }],
    ["phase change (coin texture redrawn)", (b) => { b.coinTexture.needsUpdate = true; }],
    ["phase change (coin texture swapped)", (b) => { (b.coin.material as THREE.MeshBasicMaterial).map = new THREE.Texture(); }],
    ["card image loaded (texture version)", (b) => { b.coinTexture.needsUpdate = true; }],
    ["material swapped", (b) => { b.card.material = new THREE.MeshBasicMaterial(); }],
    ["geometry attribute updated (particles)", (b) => { (b.card.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; }],
    ["shader uniform", (b) => { const m = new THREE.ShaderMaterial({ uniforms: { uProgress: { value: 0 } } }); const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), m); b.scene.add(mesh); b.settle(); m.uniforms.uProgress.value = 0.5; }],
    ["overlay scene shown (card zoom)", (b) => { b.flags.overlay = 1; }],
    ["overlay scene content", (b) => { b.overlay.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial())); }],
    ["background colour", (b) => { b.scene.background = new THREE.Color(0x101010); }],
  ];

  for (const [name, change] of changes) {
    it(`repaints on: ${name}`, () => {
      const b = board();
      b.settle();
      expect(b.framesOver(5)).toBe(0);
      change(b);
      // The change is drawn on the next tick, plus the tail, then it is still again.
      expect(b.tick()).toBe(true);
      expect(b.framesOver(TAIL_FRAMES + 3)).toBeLessThanOrEqual(TAIL_FRAMES);
      expect(b.framesOver(30)).toBe(0);
    });
  }

  it("a material shared by two meshes: a change to it or to either mesh draws", () => {
    const b = board();
    const shared = new THREE.MeshBasicMaterial({ color: 0x888888 });
    const one = new THREE.Mesh(new THREE.PlaneGeometry(), shared);
    const two = new THREE.Mesh(new THREE.PlaneGeometry(), shared);
    b.scene.add(one, two);
    b.settle();
    shared.color.set(0x999999);
    expect(b.tick()).toBe(true);
    b.settle();
    two.position.y += 1;
    expect(b.tick()).toBe(true);
    b.settle();
    one.visible = false; // the second mesh now describes the material
    expect(b.tick()).toBe(true);
  });

  it("a playing command draws every tick without a check, and the board settles after it", () => {
    const b = board();
    b.settle();
    const before = b.scheduler.stats.forced;
    b.card.position.x += 1;
    expect(b.framesOver(20, { busy: true })).toBe(20);
    expect(b.scheduler.stats.forced - before).toBe(20);
    // The first check after compares against the state before the command: drawn, then still.
    expect(b.tick()).toBe(true);
    b.settle();
    expect(b.framesOver(30)).toBe(0);
  });

  it("a hidden object's changes don't draw (they aren't on screen)", () => {
    const b = board();
    b.settle();
    b.highlight.position.x += 1;
    expect(b.tick()).toBe(false);
  });

  it("a pile card off the camera's layer doesn't draw on a move, unless its pile's swarm draws it", () => {
    const b = board();
    b.card.layers.set(31);
    b.settle();
    b.card.position.x += 1;
    expect(b.tick()).toBe(false);
    b.card.userData.drawnInstanced = true; // an expanded pile (game/pile-stack.ts)
    b.tick();
    b.settle();
    b.card.position.x += 1;
    expect(b.tick()).toBe(true);
  });

  it("an explicit request draws the next frames (UI events, input, server messages)", () => {
    const b = board();
    b.settle();
    b.scheduler.requestRender("test");
    expect(b.framesOver(TAIL_FRAMES)).toBe(TAIL_FRAMES);
    expect(b.framesOver(10)).toBe(0);
    expect(b.scheduler.stats.reasons.test).toBe(1);
  });

  it("clock-driven materials (face-down card shimmer) draw at the ambient rate", () => {
    const b = board();
    const shimmer = new THREE.Mesh(new THREE.PlaneGeometry(), new CardTransparentOverlay());
    b.scene.add(shimmer);
    b.settle();
    const frames = b.framesOver(60);
    expect(frames).toBeGreaterThanOrEqual(AMBIENT_FPS - 2);
    expect(frames).toBeLessThanOrEqual(AMBIENT_FPS + 2);
    shimmer.visible = false;
    b.settle();
    expect(b.framesOver(60)).toBe(0);
  });

  it("a highlight pulsing on the clock (assist highlights) draws at the ambient rate, not every step", () => {
    const b = board();
    const m = new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 1 } }, transparent: true });
    markClockOpacity(m);
    b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), m));
    b.settle();
    let frames = 0;
    for (let i = 0; i < 60; i++) { m.opacity = 0.5 + 0.5 * Math.sin(i / 5); m.uniforms.uOpacity.value = m.opacity; if (b.tick()) frames++; }
    expect(frames).toBeLessThanOrEqual(AMBIENT_FPS + 2);
    expect(frames).toBeGreaterThanOrEqual(AMBIENT_FPS - 2);
    // A real change still draws at once.
    b.card.position.x += 1;
    expect(b.tick()).toBe(true);
  });

  it("field shaders on the shared clock (braziers, holo tiles) draw at the ambient rate", () => {
    const b = board();
    b.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { uTime: b.clock } })));
    b.settle();
    expect(b.framesOver(60)).toBeGreaterThanOrEqual(AMBIENT_FPS - 2);
  });
});

describe("render requests", () => {
  it("every listed UI event asks for a frame (panels, menus, damage numbers, prompts, timeline, phase)", () => {
    const events = new EventBus<YGODuelUIEvents>();
    const reasons: string[] = [];
    const off = bindRenderRequests(events as never, (r) => reasons.push(r));
    for (const name of RENDER_REQUEST_EVENTS) (events.dispatch as (e: string, ...a: unknown[]) => void)(name, {});
    expect(reasons).toEqual([...RENDER_REQUEST_EVENTS]);
    off();
    (events.dispatch as (e: string, ...a: unknown[]) => void)("render-ui");
    expect(reasons.length).toBe(RENDER_REQUEST_EVENTS.length);
  });

  it("covers the events that open and close panels and menus, prompts, life points and the timeline", () => {
    for (const name of ["set-ui-menu", "toggle-ui-menu", "close-ui-menu", "set-ui-menu-visibility", "set-ui-action", "clear-ui-action", "assist-options", "duel-update-player-life-points", "render-ui", "commands-process-completed", "logs-updated"]) {
      expect(RENDER_REQUEST_EVENTS).toContain(name);
    }
  });

  it("pointer and wheel input ask for a frame (hover, drag, zoom)", () => {
    const target = new EventTarget();
    const reasons: string[] = [];
    const off = bindInputRequests(target, (r) => reasons.push(r));
    for (const type of ["pointermove", "pointerdown", "pointerup", "wheel", "touchmove"]) target.dispatchEvent(new Event(type));
    expect(reasons).toEqual(["input:pointermove", "input:pointerdown", "input:pointerup", "input:wheel", "input:touchmove"]);
    off();
    target.dispatchEvent(new Event("pointermove"));
    expect(reasons.length).toBe(5);
  });
});

describe("the safe mode switch (?render=always only)", () => {
  it("is off by default", () => {
    expect(renderMode("")).toBe("auto");
    expect(renderMode("?render=auto")).toBe("auto");
    expect(renderMode("?render=bogus")).toBe("auto");
  });

  it("is on with ?render=always", () => {
    expect(renderMode("?render=always")).toBe("always");
    expect(renderMode("?x=1&render=always")).toBe("always");
  });

  it("ignores a stored alwaysRender=true without the query param", () => {
    const storage = new Map([["ygo_player_settings", JSON.stringify({ alwaysRender: true })]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: () => {} });
    try {
      const settings = new YGOPlayerSettingsAdapter({ autoSave: false });
      expect((settings as unknown as { getConfigFromPath(k: string): unknown }).getConfigFromPath("alwaysRender")).toBeUndefined();
      expect(renderMode("")).toBe("auto");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
