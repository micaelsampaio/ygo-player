import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The field model's scenery (item 33): its unnamed blocks (Blender's default
 * names, `Plane`, `Cube004`, `Cylinder011`, ...) are static and share one
 * palette material, but each was its own draw call: 42 per field side, 84 a
 * frame. Merged by material (and shadow flags), each side draws them in one
 * call. No code looks these meshes up (it looks up named parts: zones,
 * selection meshes, the turn field, buttons), and their pixels don't change:
 * every vertex keeps its place, normal and UV.
 */
export const STATIC_DECOR_NAME = /^(Plane|Cube|Cylinder)\d*$/;
export const MERGED_DECOR_NAME = "STATIC_DECOR";

/** Merges the root's direct static decor children by material; returns how many meshes were merged. */
export function mergeStaticDecor(root: THREE.Object3D, isDecor: (o: THREE.Object3D) => boolean = (o) => STATIC_DECOR_NAME.test(o.name)): number {
  const groups = new Map<string, THREE.Mesh[]>();
  for (const child of root.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !isDecor(mesh) || !mesh.visible || mesh.children.length) continue;
    if (Array.isArray(mesh.material) || mesh.morphTargetInfluences || (mesh as THREE.SkinnedMesh).isSkinnedMesh) continue;
    const key = `${mesh.material.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}`;
    const list = groups.get(key) ?? [];
    list.push(mesh);
    groups.set(key, list);
  }
  let merged = 0;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const attributes = Object.keys(meshes[0].geometry.attributes).sort().join(",");
    if (!meshes.every((m) => Object.keys(m.geometry.attributes).sort().join(",") === attributes && !!m.geometry.index === !!meshes[0].geometry.index)) continue;
    const geometries = meshes.map((m) => {
      m.updateMatrix();
      return m.geometry.clone().applyMatrix4(m.matrix);
    });
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((g) => g.dispose());
    if (!geometry) continue;
    const first = meshes[0];
    const mesh = new THREE.Mesh(geometry, first.material);
    mesh.name = MERGED_DECOR_NAME;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    // Where the first block sat in the children list (draw order of transparent parts).
    root.children.splice(root.children.indexOf(first), 0, mesh);
    mesh.parent = root;
    for (const m of meshes) root.remove(m);
    merged += meshes.length;
  }
  return merged;
}
