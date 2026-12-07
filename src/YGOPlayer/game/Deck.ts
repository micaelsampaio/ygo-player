import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import { YGOEntity } from "../core/YGOEntity";
import type { YGOUiElement } from "../types";
import type { YGOMouseEvents } from '../core/components/YGOMouseEvents';
import { ActionUiMenu } from '../actions/ActionUiMenu';
import { GameBackCard } from './GameBackCard';
import { CARD_HEIGHT_SIZE, CARD_RATIO } from '../constants';
import { YGOTaskSequence } from '../core/components/tasks/YGOTaskSequence';
import { PositionTransition } from '../duel-events/utils/position-transition';
import { Ease } from '../scripts/ease';
import { MultipleTasks } from '../duel-events/utils/multiple-tasks';
import { chunkRandomly } from '../scripts/utils';
import { PileStack } from './pile-stack';
import { CallbackTransition } from '../duel-events/utils/callback';
import { deckOpenAction } from '../ui/actions/deck-open';

export class Deck extends YGOEntity implements YGOUiElement {

    public isUiElement: boolean = true;
    private duel: YGODuel;
    private action: ActionUiMenu;
    public player: number;
    private cards: GameBackCard[];
    /** The pile drawn as one body plus its top card (game/pile-stack.ts). */
    public readonly stack: PileStack;
    private hoverGameObject: THREE.Mesh;
    public canInteract: boolean;

    constructor({ duel, player, backCardPath, position }: { duel: YGODuel, player: number, backCardPath: string, zone: string, position: THREE.Vector3 }) {
        super();
        this.duel = duel;
        this.player = player;
        this.action = new ActionUiMenu(duel, { eventType: "deck-menu" });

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
        this.hoverGameObject.rotation.set(0, 0, THREE.MathUtils.degToRad(15));

        this.duel.core.scene.add(cube);
        this.gameObject.add(this.hoverGameObject);

        this.duel.gameController.getComponent<YGOMouseEvents>("mouse_events")?.registerElement(this);
        this.canInteract = true;

        this.cards = Array.from(new Array(60)).map((_, index) => {
            const card = new GameBackCard({ duel: this.duel, backCardPath });
            card.gameObject.position.set(cube.position.x, cube.position.y, cube.position.z + index * 0.02);
            card.gameObject.rotation.set(0, THREE.MathUtils.degToRad(180), THREE.MathUtils.degToRad(-15));
            if (!this.duel.perspective.isPlayerPOV(player)) {
                card.gameObject.rotateZ(THREE.MathUtils.degToRad(180));
            }
            return card;
        });

        this.hoverGameObject.visible = false;
        this.stack = new PileStack(this.duel.core.scene, () => this.cards.map(c => c.gameObject));
        this.stack.update();
    }

    getCardTransform(): THREE.Object3D {
        for (let i = this.cards.length - 1; i >= 0; --i) {
            if (this.cards[i].gameObject.visible) {
                return this.cards[i].gameObject;
            }
        }

        return this.gameObject;
    }

    updateDeck(size?: number) {
        const deckSize = size || this.duel.ygo.getField(this.player).mainDeck.length;
        for (let i = 0; i < this.cards.length; ++i) {
            this.cards[i].gameObject.visible = i < deckSize;
        }
        this.stack.update();
    }

    getDeckSize() {
        for (let i = this.cards.length - 1; i >= 0; --i) {
            if (this.cards[i].gameObject.visible) {
                return i + 1;
            }
        }
        return 0;
    }

    /**
     * Left click / tap / Enter: the Deck's list at once (the menu's "View Deck"); a Deck whose
     * order is hidden opens the server's search instead (your own), else its menu.
     */
    onMouseClick(event: MouseEvent): void {
        if (!this.canInteract) return;
        const open = deckOpenAction(this.duel, this.player);
        if (open === "menu") { this.onMouseContextMenu(event); return; }
        this.duel.actionManager.clearAction();
        if (open === "view") this.duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "view-main-deck", data: { duel: this.duel, deck: this } });
        else this.duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "deck-search", data: {} });
    }

    /** Right click / long-press / menu key: the Deck menu (Shuffle, Mill, View, Search, Draw). */
    onMouseContextMenu(event: MouseEvent): void {
        if (!this.canInteract) return;
        if (this.duel.config.autoChangePlayer) {
            this.duel.setActivePlayer(this.player);
        }

        this.action.eventData = { duel: this.duel, deck: this, mouseEvent: event };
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

    public createShuffleAnimation({ sequence }: { sequence: YGOTaskSequence }) {
        const cards = this.cards
            .filter(c => c.gameObject.visible)
            .map(c => ({
                card: c,
                position: c.gameObject.position.clone()
            }));

        if (cards.length === 0) return sequence;

        // Every card is drawn on its own while they move (game/pile-stack.ts).
        sequence.add(new CallbackTransition(() => this.stack.expand()));
        const cardGroups = chunkRandomly(cards, Math.max(1, Math.ceil(cards.length / 4)));

        for (let j = 0; j < 4; ++j) {
            const move = j % 2 == 0;
            const tasks = [];
            for (let g = 0; g < cardGroups.length; ++g) {
                const group = cardGroups[g];
                const offsetX = (g % 2 === 0 ? -1 : 1) * (Math.random() * 0.5 + 0.5);
                for (let i = 0; i < group.length; ++i) {
                    const { card, position } = group[i];
                    const target = move ? position.clone().add({ x: offsetX, y: 0, z: 0 }) : position.clone();

                    const task = new PositionTransition({
                        gameObject: card.gameObject,
                        position: target,
                        duration: 0.15,
                        ease: Ease.easeInOutQuad
                    });

                    tasks.push(task);
                }
            }
            sequence.add(new MultipleTasks(...tasks));
        }
        sequence.add(new CallbackTransition(() => this.stack.collapse()));

        return sequence;
    }

}