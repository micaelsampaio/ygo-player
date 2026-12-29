import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { YGOTask } from "../../core/components/tasks/YGOTask";

vi.mock("../../scripts/ygo-utils", async () => {
  const THREE = await import("three");
  return { getCardPositionInFrontOfCamera: () => new THREE.Vector3() };
});

import { CoinFlipEventHandler } from "./coin-flip-event";

describe("CoinFlipEventHandler", () => {
  it("frees the particles' geometry and material and the loaded star texture after a heads flip", () => {
    const scene = new THREE.Scene();
    const tasks: YGOTask[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];
    const disposed = new Set<unknown>();
    const orig = { g: THREE.BufferGeometry.prototype.dispose, m: THREE.Material.prototype.dispose, t: THREE.Texture.prototype.dispose };
    THREE.BufferGeometry.prototype.dispose = function (this: THREE.BufferGeometry) { disposed.add(this); geometries.push(this); };
    THREE.Material.prototype.dispose = function (this: THREE.Material) { disposed.add(this); materials.push(this); };
    THREE.Texture.prototype.dispose = function (this: THREE.Texture) { disposed.add(this); textures.push(this); };
    try {
      const loaded: THREE.Texture[] = [];
      const duel = {
        duelScene: { coinObject: new THREE.Object3D() },
        core: { scene, textureLoader: { load: () => { const t = new THREE.Texture(); loaded.push(t); return t; } } },
        createCdnUrl: (s: string) => s,
      };
      const props = {
        duel,
        event: { result: [true] },
        onCompleted: vi.fn(),
        playSound: vi.fn(),
        startTask: (t: YGOTask) => { t.start(); tasks.push(t); },
      } as never;
      new CoinFlipEventHandler(props).start();
      for (let i = 0; i < 400 && tasks.some((t) => !t.isCompleted()); i++) for (const t of tasks) if (!t.isCompleted()) t.update(0.05);

      expect(scene.children).toHaveLength(0);
      expect(geometries.length).toBeGreaterThanOrEqual(4);
      expect(materials.length).toBe(geometries.length);
      expect(disposed.has(loaded[0])).toBe(true);
    } finally {
      THREE.BufferGeometry.prototype.dispose = orig.g;
      THREE.Material.prototype.dispose = orig.m;
      THREE.Texture.prototype.dispose = orig.t;
    }
  });
});
