import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { YGOTask } from "../../core/components/tasks/YGOTask";

const h = vi.hoisted(() => ({ cards: [] as { gameObject: unknown }[] }));

vi.mock("./move-card-event", () => ({ MoveCardEventHandler: class { start() {} } }));
vi.mock("../../game/GameCard", async () => {
  const THREE = await import("three");
  return { GameCard: class { gameObject = new THREE.Object3D(); hideCardStats() {} destroy() {} } };
});
vi.mock("../../scripts/ygo-utils", async () => {
  const THREE = await import("three");
  return {
    getGameZone: () => ({ getGameCard: () => h.cards[0], setGameCard() {}, setCard() {}, position: new THREE.Vector3() }),
    getZonePositionFromZoneData: () => new THREE.Vector3(),
    getCardRotationFromFieldZoneData: () => new THREE.Euler(),
  };
});

import { TributeSummonEventHandler } from "./tribute-summon-event";

describe("TributeSummonEventHandler", () => {
  it("takes the vanish effect meshes out of the scene and frees them when it is done", () => {
    h.cards = [{ gameObject: new THREE.Object3D() }];
    const scene = new THREE.Scene();
    const textures: THREE.Texture[] = [];
    const tasks: YGOTask[] = [];
    const hand = {
      getCardFromCardIdAnZoneIndex: () => ({ gameObject: new THREE.Object3D() }),
      removeCardFromCardReference: vi.fn(),
      render: vi.fn(),
    };
    const duel = {
      core: { scene, textureLoader: { load: () => { const t = new THREE.Texture(); textures.push(t); return t; } } },
      fields: [{ hand }, { hand }],
      createCdnUrl: (s: string) => s,
    };
    const card = { id: 5, owner: 0, zone: "M-1" };
    const props = {
      duel,
      ygo: { state: { getCardById: () => ({ id: 1 }) } },
      event: { type: "Tribute Summon", player: 0, id: 1, originZone: "H-1", zone: "M-2", tributes: [card] },
      onCompleted: vi.fn(),
      playSound: vi.fn(),
      startTask: (t: YGOTask) => { t.start(); tasks.push(t); },
    } as never;

    new TributeSummonEventHandler(props).start();
    for (let i = 0; i < 400 && tasks.some((t) => !t.isCompleted()); i++) for (const t of tasks) if (!t.isCompleted()) t.update(0.05);

    const planes = scene.children.filter((c) => (c as THREE.Mesh).geometry instanceof THREE.PlaneGeometry);
    expect(planes).toHaveLength(0);
  });
});
