import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import { YGOEntity } from "../core/YGOEntity";
import type { YGOUiElement } from "../types";
import type { YGOMouseEvents } from '../core/components/YGOMouseEvents';
import type { YGOTask } from '../core/components/tasks/YGOTask';
import type { YGOTaskSequence } from '../core/components/tasks/YGOTaskSequence';
import { CardEmptyMesh } from './meshes/mesh-utils';
import { CallbackTransition } from '../duel-events/utils/callback';
import { WaitForSeconds } from '../duel-events/utils/wait-for-seconds';
import { ScaleTransition } from '../duel-events/utils/scale-transition';
import { MaterialOpacityTransition } from '../duel-events/utils/material-opacity';
import { MultipleTasks } from '../duel-events/utils/multiple-tasks';
import { PositionTransition } from '../duel-events/utils/position-transition';
import { registerTap } from "../ui/quick-action";

/**
 * A face-up pile zone (Graveyard, Banish): an invisible click area on the field, a menu on
 * click, and the "card goes in" / "card comes out" flashes. Subclasses give the size, the menu
 * and the parts of the flashes that differ.
 */
export abstract class PileZone extends YGOEntity implements YGOUiElement {

    public isUiElement: boolean = true;
    protected duel: YGODuel;
    public player: number;
    public hoverObject: THREE.Object3D | undefined;
    public position: THREE.Vector3;
    public rotation: THREE.Euler;
    public cardPosition: THREE.Vector3;
    public isMenuVisible: boolean;

    protected constructor({ duel, player, position, size, rotateForOpponent }: {
        duel: YGODuel, player: number, position: THREE.Vector3,
        /** Side of the square click area. */
        size: number,
        /** Turn the zone 180 degrees on the opponent's side. */
        rotateForOpponent: boolean,
    }) {
        super();
        this.duel = duel;
        this.player = player;
        this.isMenuVisible = false;

        const normalMaterial = new THREE.MeshBasicMaterial({ color: 0x00555, transparent: true, opacity: 0 });
        const geometry = new THREE.BoxGeometry(size, size, 0.1);
        const cube = new THREE.Mesh(geometry, normalMaterial);
        cube.position.copy(position);

        this.cardPosition = position.clone();
        this.cardPosition.z += 0.8;

        this.duel.core.scene.add(cube);
        this.gameObject = cube;

        if (rotateForOpponent && !this.duel.perspective.isPlayerPOV(this.player)) {
            this.gameObject.rotateZ(THREE.MathUtils.degToRad(180));
        }

        this.position = this.gameObject.position.clone();
        this.rotation = this.gameObject.rotation.clone();
        this.position.z += 0.1;
        this.duel.gameController.getComponent<YGOMouseEvents>("mouse_events")?.registerElement(this);
    }

    /** The menu a click opens or closes. */
    protected abstract menu(): { type: string, data: Record<string, unknown> };

    onMouseClick(event: MouseEvent): void {
        if (registerTap(this.duel, this, event)) return;
        const eventName = this.isMenuVisible ? "close-ui-menu" : "set-ui-menu";
        this.duel.events.dispatch(eventName, { group: "game-overlay", ...this.menu() })
    }

    onMouseEnter(): void {
        if (this.hoverObject) {
            this.hoverObject.visible = true;
        }
    }

    onMouseLeave(): void {
        if (this.hoverObject) {
            this.hoverObject.visible = false;
        }
    }

    /** Card flies onto the pile, flashes white and shrinks away (`shrink` is the last step). */
    protected createEnterPileEffect({ card, sequence, effectScaleZ, keepRotation, shrink }: {
        card: THREE.Object3D, sequence: YGOTaskSequence,
        effectScaleZ: number,
        /** Snap the card to the zone's rotation first. */
        keepRotation: boolean,
        shrink: () => YGOTask,
    }) {
        const cardEffect = CardEmptyMesh({
            transparent: true,
            color: 0xFFFFFF
        });
        card.add(cardEffect);
        cardEffect.position.set(0, 0, 0);
        cardEffect.rotation.set(0, 0, 0);
        cardEffect.scale.set(1.02, 1.02, effectScaleZ);
        cardEffect.material.opacity = 0;

        sequence.add(new CallbackTransition(() => {
            const isNear = card.visible && card.position.distanceTo(this.cardPosition) > 0.05 && card.position.distanceTo(this.cardPosition) < 10;

            if (!isNear) {
                card.position.copy(this.cardPosition);
            }

            card.visible = true;
            if (keepRotation) card.rotation.copy(this.rotation);
            card.scale.set(1, 1, 1);
        }))

        sequence.addMultiple(
            new WaitForSeconds(0.15),
            new MultipleTasks(
                new PositionTransition({
                    gameObject: card,
                    position: this.cardPosition.clone(),
                    duration: 0.2,
                }),
                new ScaleTransition({
                    gameObject: card,
                    scale: new THREE.Vector3(0.65, 0.65, 0.65),
                    duration: 0.2
                }),
                new MaterialOpacityTransition({
                    material: cardEffect.material,
                    opacity: 1,
                    duration: 0.2,
                })
            ),
            shrink(),
            new CallbackTransition(() => {
                card.remove(cardEffect);
            })
        )
    }

    /** Card pops out of the pile at `rotation`, white, then fades to normal. */
    protected createLeavePileEffect({ card, sequence, rotation }: { card: THREE.Object3D, sequence: YGOTaskSequence, rotation: THREE.Euler }) {
        const cardEffect = CardEmptyMesh({
            transparent: true,
            color: 0xFFFFFF
        });
        card.add(cardEffect);
        cardEffect.position.set(0, 0, 0);
        cardEffect.rotation.set(0, 0, 0);
        cardEffect.scale.set(1.01, 1.01, 1.01);
        cardEffect.material.opacity = 1;

        sequence.addMultiple(
            new CallbackTransition(() => {
                card.visible = true;
                card.scale.set(0, 0, 0);
                card.position.copy(this.cardPosition);
                card.rotation.copy(rotation);
            }),
            new ScaleTransition({
                gameObject: card,
                scale: new THREE.Vector3(1.35, 1.35, 1.35),
                duration: 0.25
            }),
            new MultipleTasks(
                new ScaleTransition({
                    gameObject: card,
                    scale: new THREE.Vector3(1, 1, 1),
                    duration: 0.2
                }),
                new MaterialOpacityTransition({
                    material: cardEffect.material,
                    opacity: 0,
                    duration: 0.2
                })
            ),
            new WaitForSeconds(0.15),
            new CallbackTransition(() => {
                card.remove(cardEffect);
            })
        )
    }
}
