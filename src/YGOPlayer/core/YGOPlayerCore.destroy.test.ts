import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GameModalOverlayMesh } from "../game/meshes/mesh-utils";
import { YGOPlayerCore } from "./YGOPlayerCore";

/** A core with stub parts: destroy() only touches the renderer, post-fx, events controller and the two scenes. */
function fakeCore() {
  const renderer = { setAnimationLoop: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn() };
  const scene = { traverse: vi.fn(), children: [] as unknown[], remove: vi.fn() };
  const core = Object.assign(Object.create(YGOPlayerCore.prototype), {
    renderer,
    postFx: { dispose: vi.fn() },
    eventsController: new AbortController(),
    scene,
    sceneOverlay: { ...scene, children: [] },
  }) as YGOPlayerCore;
  return { core, renderer };
}

describe("YGOPlayerCore.destroy", () => {
  it("keeps the renderer and its WebGL context for a config change (the next duel draws on the same canvas)", () => {
    const { core, renderer } = fakeCore();
    core.destroy();
    expect(renderer.setAnimationLoop).toHaveBeenCalledWith(null);
    expect(renderer.dispose).not.toHaveBeenCalled();
    expect(renderer.forceContextLoss).not.toHaveBeenCalled();
  });

  it("disposes the renderer and drops the context when the canvas is gone for good", () => {
    const { core, renderer } = fakeCore();
    core.destroy(true);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
  });

  it("frees the shared unit plane (its dispose listener holds the renderer) and leaves it usable for another open board", () => {
    const plane = GameModalOverlayMesh().geometry;
    const onDispose = vi.fn();
    plane.addEventListener("dispose", onDispose);
    const { core } = fakeCore();
    core.destroy();
    expect(onDispose).toHaveBeenCalledTimes(1);
    // A second board still gets the same plane with its vertices.
    expect(GameModalOverlayMesh().geometry).toBe(plane);
    expect(plane.getAttribute("position")).toBeDefined();
    expect(plane).toBeInstanceOf(THREE.PlaneGeometry);
  });
});
