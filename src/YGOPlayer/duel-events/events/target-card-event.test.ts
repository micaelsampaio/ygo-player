import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { YGOTask } from "../../core/components/tasks/YGOTask";

const h = vi.hoisted(() => ({ card: null as unknown }));

vi.mock("../../scripts/ygo-utils", () => ({
  getGameZone: () => ({ getGameCard: () => h.card }),
  getZonePositionFromZoneData: vi.fn(),
  getCardRotationFromPlayerIndex: vi.fn(),
}));
vi.mock("../../game/GameCard", () => ({ GameCard: class {} }));

import { TargetCardEventHandler } from "./target-card-event";

describe("TargetCardEventHandler", () => {
  it("frees the selection frame's geometry and both materials once it is gone", () => {
    h.card = { gameObject: new THREE.Object3D(), destroy: vi.fn() };
    const scene = new THREE.Scene();
    const tasks: YGOTask[] = [];
    const geometries = new Set<unknown>();
    const materials = new Set<unknown>();
    const orig = { g: THREE.BufferGeometry.prototype.dispose, m: THREE.Material.prototype.dispose };
    THREE.BufferGeometry.prototype.dispose = function (this: THREE.BufferGeometry) { geometries.add(this); };
    THREE.Material.prototype.dispose = function (this: THREE.Material) { materials.add(this); };
    try {
      const duel = { core: { scene }, createCdnUrl: (s: string) => s };
      const props = {
        duel,
        event: { originZone: "M-1", id: 1, player: 0, type: "Target" },
        onCompleted: vi.fn(),
        playSound: vi.fn(),
        startTask: (t: YGOTask) => { t.start(); tasks.push(t); },
      } as never;
      new TargetCardEventHandler(props).start();
      const meshes = scene.children.slice() as THREE.Mesh[];
      expect(meshes).toHaveLength(2);
      for (let i = 0; i < 400 && tasks.some((t) => !t.isCompleted()); i++) for (const t of tasks) if (!t.isCompleted()) t.update(0.05);

      expect(scene.children).toHaveLength(0);
      expect(geometries.has(meshes[0].geometry)).toBe(true);
      expect(materials.has(meshes[0].material)).toBe(true);
      expect(materials.has(meshes[1].material)).toBe(true);
    } finally {
      THREE.BufferGeometry.prototype.dispose = orig.g;
      THREE.Material.prototype.dispose = orig.m;
    }
  });
});
