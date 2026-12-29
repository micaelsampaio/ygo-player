import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { YGOPlayerRemoteActions } from "ygo-core";
import type { YGOTask } from "./components/tasks/YGOTask";

vi.mock("../scripts/sprite", async () => {
  const THREE = await import("three");
  return { createAtlasSprite: vi.fn(() => new THREE.Sprite(new THREE.SpriteMaterial())) };
});

import { createAtlasSprite } from "../scripts/sprite";
import { YGODuelScene } from "./YGODuelScene";

describe("YGODuelScene remote action sprites", () => {
  it("reuses a hidden sprite for the next action of the same kind", () => {
    const tasks: YGOTask[] = [];
    const scene = new THREE.Scene();
    const hand = { getCardHandPivot: () => 10 };
    const duel = {
      core: { scene },
      perspective: { isPlayerPOV: (p: number) => p === 0, localSide: 0 },
      fields: [{ hand }, { hand }],
      createCdnUrl: (s: string) => s,
      soundController: { playSound: vi.fn() },
      tasks: { startTask: (t: YGOTask) => { t.start(); tasks.push(t); } },
    };
    const duelScene = new YGODuelScene(duel as never) as unknown as { processPlayerAction(a: { player: number; action: YGOPlayerRemoteActions }): void };
    const run = () => { for (let i = 0; i < 400 && tasks.some((t) => !t.isCompleted()); i++) for (const t of tasks) if (!t.isCompleted()) t.update(0.05); };

    duelScene.processPlayerAction({ player: 1, action: YGOPlayerRemoteActions.OK });
    run();
    const first = scene.children[0];
    expect(first.visible).toBe(false);
    expect(first.position.y).toBe(6); // pivot 10 - 4 (player 1 is not at the bottom)
    vi.mocked(createAtlasSprite).mockClear();

    duelScene.processPlayerAction({ player: 1, action: YGOPlayerRemoteActions.OK });
    expect(createAtlasSprite).not.toHaveBeenCalled();
    expect(scene.children).toEqual([first]);
    expect(first.visible).toBe(true);
    expect(first.position.y).toBe(6);
    expect(first.scale.x).toBeCloseTo(0.2);
  });
});
