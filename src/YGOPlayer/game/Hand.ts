import * as THREE from "three";
import { Card, YGOGameUtils } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import { YGOEntity } from "../core/YGOEntity";
import { GameCardHand } from "./GameCardHand";
import { CARD_HEIGHT_SIZE } from "../constants";
import { GameHandZone } from "./GameHandZone";
import { stopPulse } from "./object-pulse";
import { handLayerZ } from "./hand-stack";
import { challengeMark } from "../domain/readable-card";

export class GameHand extends YGOEntity {
  private duel: YGODuel;
  public canHoverHand: boolean = true;
  public canClickHand: boolean = true;
  public cards: GameCardHand[];
  private player: number;
  public showHand: boolean;
  public gameHandZone: GameHandZone;

  constructor(duel: YGODuel, player: number) {
    super();
    this.duel = duel;
    this.player = player;
    this.cards = [];
    this.showHand = false;
    this.gameHandZone = new GameHandZone(duel, player);

    this.duel.core.events.on("resize", () => {
      this.render();
    });
  }

  public disableHand() { }

  public enableHand() { }

  public onCardHover() { }

  getCard(index: number): GameCardHand {
    return this.cards[index];
  }

  getCardFromReference(card: Card): GameCardHand {
    return this.cards.find((c) => c.card === card)!;
  }

  getCardFromCardId(id: number): GameCardHand {
    return this.cards.find((c) => c.card.id === id)!;
  }

  getCardFromCardIdAnZoneIndex(id: number, zoneIndex: number): GameCardHand {
    if (zoneIndex < 0) {
      return this.cards.find((c) => c.card.id === id)!;
    }
    return this.cards.find((c, index) => c.card.id === id && zoneIndex === index)!;
  }

  removeCardFromCardReference(card: Card) {
    const index = this.cards.findIndex((c) => c.card === card);

    if (index >= 0) {
      this.cards[index].destroy();
      this.cards = this.cards.filter((_, i) => i !== index);
      this.cards.forEach((c, index) => (c.handIndex = index));
    }
  }

  removeCardFromGameCardReference(card?: GameCardHand) {
    if (!card) return;
    const index = this.cards.findIndex((c) => c === card);
    if (index >= 0) {
      this.cards[index].destroy();
      this.cards = this.cards.filter((_, i) => i !== index);
      this.cards.forEach((c, index) => (c.handIndex = index));
    }
  }

  public getCardHandPivot() {
    const cardHeight = CARD_HEIGHT_SIZE;
    const camera = this.duel.camera;
    const distance = camera.position.z;
    const baseHandZ = 6;
    const fov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
    const visibleHeightAtZ = 2 * Math.tan(fov / 2) * Math.abs(distance - baseHandZ);
    const screenEdgeOffset = 0.15;
    const minVisibleHeight = cardHeight * 0.1;

    let handY = 0;

    if (this.duel.perspective.isPlayerPOV(this.player)) {
      handY = -visibleHeightAtZ / 2 + screenEdgeOffset;

      if (handY < -visibleHeightAtZ / 2 + minVisibleHeight) {
        handY = -visibleHeightAtZ / 2 + minVisibleHeight;
      }

      if (handY < -12.5) {
        handY = -12.5;
      }
    } else {
      handY = visibleHeightAtZ / 2 - screenEdgeOffset;

      if (handY > visibleHeightAtZ / 2 - minVisibleHeight) {
        handY = visibleHeightAtZ / 2 - minVisibleHeight;
      }

      if (handY > 12.5) {
        handY = 12.5;
      }
    }

    return handY;
  }

  render() {
    const handPivot = this.getCardHandPivot();
    const gameField = this.duel.fields[this.player];
    const totalCards = gameField.hand.cards.length;
    const cardsTransforms = this.getCardsTransforms(totalCards);
    const cardRotation = this.getCardsRotation();

    this.gameHandZone.gameObject.position.y = handPivot;

    for (let i = 0; i < totalCards; ++i) {
      const index = this.duel.perspective.isPlayerPOV(this.player) ? i : totalCards - 1 - i;
      const handCard = gameField.hand.getCard(index)!;
      handCard.position = cardsTransforms[index].position;
      handCard.gameObject.position.copy(handCard.position);
      // A double-click pulse still running would end on the old layout's scale.
      stopPulse(handCard.gameObject);
      handCard.gameObject.scale.copy(cardsTransforms[index].scale);
      handCard.gameObject.rotation.setFromVector3(cardRotation);
      // Slot i is the card's place from the left on screen: the card to its right covers it.
      handCard.setStackSlot(i);
      handCard.gameObject.visible = true;
      // The face shows when the cards are visible to this client, not only when it controls them:
      // revealOpponentCards ("Show the bot's cards") shows the bot's hand without control, and with
      // controlCards here its faces were the hidden material (black).
      // A challenge's hidden card that went from the field to the hand stays a card back.
      handCard.setIsVisible(this.duel.fields[this.player].settings.showCards && challengeMark(this.duel, handCard.card, YGOGameUtils.createZone("H", this.player), undefined) !== false);
    }
  }

  public getCardsTransforms(handSize: number): { position: THREE.Vector3, scale: THREE.Vector3 }[] {
    const cardPositions: { position: THREE.Vector3, scale: THREE.Vector3 }[] = new Array(handSize);
    const cardWidth = 10;
    const cardSpacing = 2.7;
    const baseHandZ = 6;
    const handDistribution = 22;
    const handY = this.getCardHandPivot();
    const totalCards = handSize;
    const normalHandWidth = (totalCards - 1) * cardSpacing + cardWidth;
    const needsCompression = normalHandWidth > handDistribution;

    let actualSpacing = cardSpacing;
    let actualWidth = normalHandWidth;

    if (needsCompression) {
      actualSpacing = (handDistribution - cardWidth) / (totalCards - 1);
      actualWidth = handDistribution;
    }

    const offsetX = this.duel.core.isMobileLayout ? 0 : 1;

    for (let i = 0; i < totalCards; ++i) {
      const index = this.duel.perspective.isPlayerPOV(this.player) ? i : totalCards - 1 - i;
      const xOffset = -actualWidth / 2 + cardWidth / 2 + i * actualSpacing;
      // Slot i's layer (hand-stack): the card to its right sits in front of it.
      const handZ = baseHandZ + handLayerZ(i);
      const position = new THREE.Vector3(xOffset - offsetX, handY, handZ); // TODO MAKE the math mathing -1 is a dirty fix
      const scale = new THREE.Vector3(1, 1, 1);

      if (needsCompression) {
        const scaleMultiplier = 1 - 0.02 * Math.abs(i - totalCards / 2) / (totalCards / 2);
        scale.set(scaleMultiplier, scaleMultiplier, 1);
      } else {
        scale.set(1, 1, 1);
      }

      cardPositions[index] = {
        position,
        scale: scale,
      }
    }

    return cardPositions;
  }

  public getCardsRotation() {
    const rotation = this.duel.perspective.isPlayerPOV(this.player) ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(0, this.showHand ? 0 : THREE.MathUtils.degToRad(180), THREE.MathUtils.degToRad(180));
    return rotation;
  }

  public destroyAllCards() {
    this.cards.forEach(card => card.destroy());
    this.cards.length = 0;
  }
}
