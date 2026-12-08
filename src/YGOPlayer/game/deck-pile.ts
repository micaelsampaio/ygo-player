import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import { YGOEntity } from "../core/YGOEntity";
import type { YGOUiElement } from "../types";
import type { YGOMouseEvents } from '../core/components/YGOMouseEvents';
import { ActionUiMenu } from '../actions/ActionUiMenu';
import { GameBackCard } from './GameBackCard';
import { CARD_HEIGHT_SIZE, CARD_RATIO } from '../constants';
import { PileStack } from './pile-stack';

/**
 * A face-down pile (Deck, Extra Deck): a click area, a hover highlight, 60 back cards stacked
 * on it (drawn through PileStack) and a context menu. Subclasses give the tilt, the menu and
 * what a click does.
 */
export abstract class DeckPile extends YGOEntity implements YGOUiElement {

    public isUiElement: boolean = true;
    protected duel: YGODuel;
    protected action: ActionUiMenu;
    public player: number;
    protected cards: GameBackCard[];
    /** The pile drawn as one body plus its top card (game/pile-stack.ts). */
    public readonly stack: PileStack;
    protected hoverGameObject: THREE.Mesh;
    public canInteract: boolean;

    protected constructor({ duel, player, backCardPath, position, tiltDeg, menuEventType }: {
        duel: YGODuel, player: number, backCardPath: string, position: THREE.Vector3,
        /** Hover highlight rotation; the back cards lean the other way. */
        tiltDeg: number,
        menuEventType: string,
    }) {
        super();
        this.duel = duel;
        this.player = player;
        this.action = new ActionUiMenu(duel, { eventType: menuEventType });

        const material = new THREE.MeshBasicMaterial({ color: 0x00555, transparent: true, opacity: 0 });
        const hoverMaterial = new THREE.MeshBasicMaterial({ color: this.duel.perspective.isPlayerPOV(player) ? 0x0000ff : 0xff0000, transparent: true, opacity: 0.55 });

        const geometry = new THREE.BoxGeometry(4, 4, 0.1);
        const cube = new THREE.Mesh(geometry, material);
        this.gameObject = cube;
        cube.position.copy(position);

        const cardSize = CARD_HEIGHT_SIZE * 1.3;
        const hoverGeometry = new THREE.PlaneGeometry(cardSize / CARD_RATIO * 1.2, cardSize);
        this.hoverGameObject = new THREE.Mesh(hoverGeometry, hoverMaterial);

        this.hoverGameObject.position.set(0, 0, 0.1);
        this.hoverGameObject.rotation.set(0, 0, THREE.MathUtils.degToRad(tiltDeg));

        this.duel.core.scene.add(cube);
        this.gameObject.add(this.hoverGameObject);

        this.duel.gameController.getComponent<YGOMouseEvents>("mouse_events")?.registerElement(this);
        this.canInteract = true;

        this.cards = Array.from(new Array(60)).map((_, index) => {
            const card = new GameBackCard({ duel: this.duel, backCardPath });
            card.gameObject.position.set(cube.position.x, cube.position.y, cube.position.z + index * 0.02);
            card.gameObject.rotation.set(0, THREE.MathUtils.degToRad(180), THREE.MathUtils.degToRad(-tiltDeg));
            if (!this.duel.perspective.isPlayerPOV(player)) {
                card.gameObject.rotateZ(THREE.MathUtils.degToRad(180));
            }
            return card;
        });

        this.hoverGameObject.visible = false;
        this.stack = new PileStack(this.duel.core.scene, () => this.cards.map(c => c.gameObject));
        this.stack.update();
    }

    /** The topmost visible back card, else the pile's click area. */
    protected topBackCardTransform(): THREE.Object3D {
        for (let i = this.cards.length - 1; i >= 0; --i) {
            if (this.cards[i].gameObject.visible) {
                return this.cards[i].gameObject;
            }
        }

        return this.gameObject;
    }

    /** Shows the first `size` back cards and hides the rest. */
    protected showBackCards(size: number) {
        for (let i = 0; i < this.cards.length; ++i) {
            this.cards[i].gameObject.visible = i < size;
        }
        this.stack.update();
    }

    /** What the context menu receives. */
    protected abstract menuEventData(event: MouseEvent): Record<string, unknown>;

    /** Right click / long-press / menu key: the pile's menu. */
    onMouseContextMenu(event: MouseEvent): void {
        if (!this.canInteract) return;
        if (this.duel.config.autoChangePlayer) {
            this.duel.setActivePlayer(this.player);
        }

        this.action.eventData = this.menuEventData(event);
        this.duel.actionManager.setAction(this.action);
    }

    onMouseEnter(): void {
        if (!this.canInteract) return;
        this.hoverGameObject.visible = true;
    }

    onMouseLeave(): void {
        if (!this.canInteract) return;
        this.hoverGameObject.visible = false;
    }
}
