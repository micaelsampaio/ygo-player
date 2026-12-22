import { describe, expect, it, vi } from "vitest";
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
});
