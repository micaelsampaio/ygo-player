import * as THREE from 'three';
import { YGOEntity } from "../core/YGOEntity";
import type { YGODuel } from '../core/YGODuel';
import { getCardGeometry } from './materials/card-mesh-resources';

export class GameBackCard extends YGOEntity {
    private duel: YGODuel;

    constructor({ duel, backCardPath }: { duel: YGODuel, backCardPath: string }) {
        super();

        this.duel = duel;

        // The shared card box: the same size, and drawn in 3 parts (card-mesh-resources.ts).
        const geometry = getCardGeometry();
        const backTexture = this.duel.assets.getTexture(backCardPath);
        const backMaterial = new THREE.MeshBasicMaterial({ map: backTexture });  // Back
        const depthMaterial = new THREE.MeshBasicMaterial({ color: 0xb5b5b5 }); // Depth

        const materials = [
            depthMaterial, // Right (depth)
            depthMaterial, // Left (depth)
            depthMaterial, // Top (depth)
            depthMaterial,  // Bottom (depth)
            depthMaterial, // Front
            backMaterial,  // Back
        ];

        this.gameObject = new THREE.Mesh(geometry, materials);

        this.duel.core.scene.add(this.gameObject);

    }

    destroy() {
        this.duel.destroy(this);
    }
}