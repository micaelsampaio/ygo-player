import * as THREE from 'three';
import type { YGODuel } from "../core/YGODuel";
import type { GameCard } from './GameCard';
import { Card } from 'ygo-core';
import { DeckPile } from './deck-pile';

export class ExtraDeck extends DeckPile {

    public position: THREE.Vector3;
    public faceDownRotation: THREE.Euler;
    public faceUpCards: GameCard[];
    public isMenuVisible: boolean;

    constructor({ duel, player, position, backCardPath }: { duel: YGODuel, player: number, zone: string, backCardPath: string, position: THREE.Vector3 }) {
        super({ duel, player, backCardPath, position, tiltDeg: -15, menuEventType: "extra-deck-pile-menu" });
        this.isMenuVisible = false;

        this.position = position.clone();
        this.faceDownRotation = this.gameObject.rotation.clone();
        this.faceDownRotation.y += THREE.MathUtils.degToRad(180);

        this.faceUpCards = [];
    }

    getCardTransform(): THREE.Object3D {
        if (this.faceUpCards.length > 0) {
            return this.faceUpCards[this.faceUpCards.length - 1].gameObject;
        }
        return this.topBackCardTransform();
    }

    updateExtraDeck() {
        const deckSize = this.duel.ygo.getField(this.player).extraDeck.length;
        this.showBackCards(deckSize);

        for (let i = 0; i < this.faceUpCards.length; ++i) {
            const card = this.faceUpCards[i];
            const index = deckSize + i + 1;
            card.gameObject.position.set(this.gameObject.position.x, this.gameObject.position.y, this.gameObject.position.z + index * 0.02);
            card.gameObject.rotation.set(0, 0, THREE.MathUtils.degToRad(-15));
            if (!this.duel.perspective.isPlayerPOV(this.player)) {
                card.gameObject.rotateZ(THREE.MathUtils.degToRad(180));
            }
        }
    }

    getGameCard(card: Card): GameCard {
        for (let i = 0; i < this.faceUpCards.length; ++i) {
            if (card === this.faceUpCards[i].cardReference) {
                return this.faceUpCards[i]
            }
        }
        return null!;
    }

    destroyGameCard(card: Card) {
        this.faceUpCards = this.faceUpCards.filter(c => {
            if (c.cardReference === card) {
                c.destroy();
                return false;
            }
            return true;
        })
    }

    /** Left click / tap / Enter: the Extra Deck's list at once (the menu's "View Extra Deck"). */
    onMouseClick(_event: MouseEvent): void {
        if (!this.canInteract) return;
        this.duel.actionManager.clearAction();
        this.duel.events.dispatch("set-ui-menu", { group: "game-overlay", type: "extra-deck", data: { player: this.player, extraDeck: this } });
    }

    /** Right click / long-press / menu key: the Extra Deck menu (View, Reveal, Banish FD/FU Random). */
    protected menuEventData(_event: MouseEvent): Record<string, unknown> {
        return { duel: this.duel, player: this.player, extraDeck: this };
    }
}
