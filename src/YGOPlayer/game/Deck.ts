import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import { YGOTaskSequence } from '../core/components/tasks/YGOTaskSequence';
import { PositionTransition } from '../duel-events/utils/position-transition';
import { Ease } from '../scripts/ease';
import { MultipleTasks } from '../duel-events/utils/multiple-tasks';
import { chunkRandomly } from '../scripts/utils';
import { CallbackTransition } from '../duel-events/utils/callback';
import { deckOpenAction } from '../ui/actions/deck-open';
import { DeckPile } from './deck-pile';

export class Deck extends DeckPile {

    constructor({ duel, player, backCardPath, position }: { duel: YGODuel, player: number, backCardPath: string, zone: string, position: THREE.Vector3 }) {
        super({ duel, player, backCardPath, position, tiltDeg: 15, menuEventType: "deck-menu" });
    }

    getCardTransform(): THREE.Object3D {
        return this.topBackCardTransform();
    }

    updateDeck(size?: number) {
        this.showBackCards(size || this.duel.ygo.getField(this.player).mainDeck.length);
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
     * Left click / tap / Enter: in a manual duel the Deck's menu (Draw first); where the engine
     * draws for you its list at once, or the server's search when its order is hidden (deck-open.ts).
     */
    onMouseClick(event: MouseEvent): void {
        if (!this.canInteract) return;
        const open = deckOpenAction(this.duel, this.player);
        if (open === "menu") { this.onMouseContextMenu(event); return; }
        this.duel.actionManager.clearAction();
        if (open === "view") this.duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "view-main-deck", data: { duel: this.duel, deck: this } });
        else this.duel.events.dispatch("toggle-ui-menu", { group: "game-popup", type: "deck-search", data: {} });
    }

    /** Right click / long-press / menu key: the Deck menu (Draw, look through it, Shuffle, Mill). */
    protected menuEventData(event: MouseEvent): Record<string, unknown> {
        return { duel: this.duel, deck: this, mouseEvent: event };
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