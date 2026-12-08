import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import type { YGOTaskSequence } from '../core/components/tasks/YGOTaskSequence';
import { ScaleTransition } from '../duel-events/utils/scale-transition';
import { PileZone } from './pile-zone';

export class Banish extends PileZone {

    constructor({ duel, player, position }: { duel: YGODuel, player: number, zone: string, position: THREE.Vector3 }) {
        super({ duel, player, position, size: 2.8, rotateForOpponent: false });
    }

    protected menu(): { type: string, data: Record<string, unknown> } {
        return { type: "banish", data: { banish: this } };
    }

    createBanishCardEffect({ card, sequence }: { card: THREE.Object3D, sequence: YGOTaskSequence }) {
        this.createEnterPileEffect({
            card, sequence, effectScaleZ: 1.2, keepRotation: false,
            shrink: () => new ScaleTransition({
                gameObject: card,
                scale: new THREE.Vector3(0.2, 0.2, 0.2),
                duration: 0.15
            }),
        });
    }

    createMoveFromBanishCardEffect({ card, sequence }: { card: THREE.Object3D, sequence: YGOTaskSequence }) {
        const rotation: THREE.Euler = new THREE.Euler(0, 0, THREE.MathUtils.degToRad(90 + (this.duel.perspective.isPlayerPOV(this.player) ? 0 : 180)));
        this.createLeavePileEffect({ card, sequence, rotation });
    }
}
