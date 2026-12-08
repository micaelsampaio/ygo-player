import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import type { YGOTaskSequence } from '../core/components/tasks/YGOTaskSequence';
import { ScaleTransition } from '../duel-events/utils/scale-transition';
import { MultipleTasks } from '../duel-events/utils/multiple-tasks';
import { RotationTransition } from '../duel-events/utils/rotation-transition';
import { PileZone } from './pile-zone';

export class Graveyard extends PileZone {

    constructor({ duel, player, position }: { duel: YGODuel, player: number, zone: string, position: THREE.Vector3 }) {
        super({ duel, player, position, size: 3, rotateForOpponent: true });
    }

    protected menu(): { type: string, data: Record<string, unknown> } {
        return { type: "gy", data: { graveyard: this } };
    }

    createSendToGraveyardEffect({ card, sequence }: { card: THREE.Object3D, sequence: YGOTaskSequence }) {
        this.createEnterPileEffect({
            card, sequence, effectScaleZ: 1.02, keepRotation: true,
            // The target rotation is read now, when the sequence is built (as before).
            shrink: () => new MultipleTasks(
                new ScaleTransition({
                    gameObject: card,
                    scale: new THREE.Vector3(0.2, 0.2, 0.2),
                    duration: 0.3
                }),
                new RotationTransition({
                    gameObject: card,
                    rotation: new THREE.Euler(card.rotation.x + THREE.MathUtils.degToRad(90), card.rotation.y + THREE.MathUtils.degToRad(90), card.rotation.z),
                    duration: 0.3
                })
            ),
        });
    }

    createMoveFromGraveyardEffect({ card, sequence }: { card: THREE.Object3D, sequence: YGOTaskSequence }) {
        this.createLeavePileEffect({ card, sequence, rotation: this.rotation });
    }
}
