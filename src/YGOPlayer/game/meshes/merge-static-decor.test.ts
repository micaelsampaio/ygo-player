import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MERGED_DECOR_NAME, mergeStaticDecor } from "./merge-static-decor";

function field() {
  const root = new THREE.Group();
  const palette = new THREE.MeshStandardMaterial({ name: "GameColors" });
  const other = new THREE.MeshStandardMaterial();
  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, pos: [number, number, number], rotZ = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.name = name; m.position.set(...pos); m.rotation.z = rotZ; m.scale.set(1, 2, 1);
    root.add(m);
    return m;
  };
  add("Plane", new THREE.PlaneGeometry(2, 2), palette, [0, 0, 0]);
  add("Cube004", new THREE.BoxGeometry(1, 1, 1), palette, [3, 1, 0], 0.3);
  add("Cylinder011", new THREE.CylinderGeometry(0.5, 0.5, 2), palette, [-3, 2, 1]);
  add("Cube012", new THREE.BoxGeometry(1, 1, 1), other, [5, 5, 0]);
  add("GY_SELECTION_MESH", new THREE.PlaneGeometry(1, 1), palette, [1, 1, 0]);
  add("player_turn_field", new THREE.PlaneGeometry(1, 1), palette, [2, 2, 0]);
  return { root, palette, other };
}

const worldBox = (o: THREE.Object3D) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };
const triangles = (root: THREE.Object3D) => { let n = 0; root.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3; }); return n; };

describe("the field's static decor (item 33)", () => {
  it("merges the unnamed blocks sharing a material into one mesh", () => {
    const { root, palette } = field();
    const box = worldBox(root);
    const tris = triangles(root);
    expect(mergeStaticDecor(root)).toBe(3);
    const merged = root.children.filter((c) => c.name === MERGED_DECOR_NAME) as THREE.Mesh[];
    expect(merged).toHaveLength(1);
    expect(merged[0].material).toBe(palette);
    // Same place, same triangles: the pixels don't change.
    expect(worldBox(root).equals(box)).toBe(true);
    expect(triangles(root)).toBe(tris);
  });

  it("keeps the named parts the code looks up, and a block with its own material", () => {
    const { root, other } = field();
    mergeStaticDecor(root);
    const names = root.children.map((c) => c.name);
    expect(names).toContain("GY_SELECTION_MESH");
    expect(names).toContain("player_turn_field");
    expect(root.children.find((c) => c.name === "Cube012")).toBeDefined();
    expect((root.children.find((c) => c.name === "Cube012") as THREE.Mesh).material).toBe(other);
  });

  it("a merged field still clones (the second side) and a second merge changes nothing", () => {
    const { root } = field();
    mergeStaticDecor(root);
    const count = root.children.length;
    expect(mergeStaticDecor(root)).toBe(0);
    expect(root.clone().children).toHaveLength(count);
  });

  it("groups by shadow flags", () => {
    const { root } = field();
    (root.children[0] as THREE.Mesh).castShadow = true;
    expect(mergeStaticDecor(root)).toBe(2);
  });
});
