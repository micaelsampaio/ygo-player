import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { AimArrow } from "./battle-fx";

/** The arrow's textures live and die with the arrow: a module-level texture, once uploaded, keeps the renderer that drew it alive. */
describe("AimArrow textures", () => {
  it("gives every arrow its own map and alpha map, and disposes both on hide", () => {
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ createLinearGradient: () => ({ addColorStop() {} }), fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }) }),
    });
    const scene = new THREE.Scene();
    const duel = { core: { scene } } as never;
    const maps: THREE.Texture[] = [];
    const spy = vi.spyOn(THREE.Texture.prototype, "dispose");
    const arrow = new AimArrow(duel);
    const material = () => (scene.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    arrow.show(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 0, 0), 0.016);
    maps.push(material().map!, material().alphaMap!);
    arrow.hide();
    expect(spy).toHaveBeenCalledWith();
    expect(spy.mock.instances).toEqual(expect.arrayContaining(maps));
    arrow.show(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 0, 0), 0.016);
    expect(material().alphaMap).not.toBe(maps[1]);
    spy.mockRestore();
    vi.unstubAllGlobals();
  });
});
