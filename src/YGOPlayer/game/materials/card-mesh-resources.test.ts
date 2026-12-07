import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildCardFaceMaterials, getCardColorMaterial, getCardGeometry, mergeCardEdgeGroups } from "./card-mesh-resources";

describe("the card box (item 33: 3 draw calls instead of 6)", () => {
  it("draws its four edges as one part with the edge material, then the front and the back", () => {
    const g = getCardGeometry();
    expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 4, 5]);
    // Every triangle of the box is still drawn, each with the material it had.
    const plain = new THREE.BoxGeometry(1, 1, 1);
    const materialOf = (geometry: THREE.BufferGeometry) => {
      const out: number[] = [];
      for (const group of geometry.groups) for (let i = group.start; i < group.start + group.count; i++) out[i] = group.materialIndex!;
      return out;
    };
    const before = materialOf(plain).map((m) => (m <= 3 ? 0 : m));
    expect(materialOf(mergeCardEdgeGroups(plain))).toEqual(before);
    expect(materialOf(g)).toHaveLength(g.index!.count);
  });

  it("works with the card's 6-entry material array: edges, front, back", () => {
    const front = getCardColorMaterial(0x00ff00), back = getCardColorMaterial(0x0000ff);
    const materials = buildCardFaceMaterials(front, back);
    const g = getCardGeometry();
    expect(materials[g.groups[0].materialIndex!]).toBe(materials[1]);
    expect(materials[g.groups[1].materialIndex!]).toBe(front);
    expect(materials[g.groups[2].materialIndex!]).toBe(back);
  });

  it("leaves a geometry it doesn't recognise as it is", () => {
    const plane = new THREE.PlaneGeometry(1, 1);
    expect(mergeCardEdgeGroups(plane).groups).toHaveLength(0);
  });
});
