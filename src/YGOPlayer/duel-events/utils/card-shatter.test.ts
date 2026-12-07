import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { YGODuel } from "../../core/YGODuel";
import { CardShatterTask } from "./card-shatter";

function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
  camera.position.set(0, 0, 20);
  const duel = { core: { scene, camera } } as unknown as YGODuel;
  const card = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  scene.add(card);
  return { scene, duel, card };
}

describe("CardShatterTask", () => {
  it("draws each shard in one pass: a flat triangle shows one side, so three.js's back/front pair is not needed", () => {
    const { scene, duel, card } = setup();
    const task = new CardShatterTask(duel, card);
    task.start();
    const shards: THREE.Mesh[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.renderOrder === 10) shards.push(o as THREE.Mesh); });
    expect(shards).toHaveLength(18);
    for (const shard of shards) {
      expect(shard.geometry.getAttribute("position").count).toBe(3);
      const m = shard.material as THREE.Material;
      expect(m.side).toBe(THREE.DoubleSide);
      expect(m.transparent).toBe(true);
      expect(m.forceSinglePass).toBe(true);
    }
    // The card's own material is a copy's source only: untouched.
    expect((card.material as THREE.Material).forceSinglePass).toBe(false);
  });

  it("removes everything it added when it ends", () => {
    const { scene, duel, card } = setup();
    const task = new CardShatterTask(duel, card);
    task.start();
    expect(scene.children).toHaveLength(2);
    for (let i = 0; i < 20; i++) task.update(0.05);
    expect(scene.children).toEqual([card]);
  });
});
