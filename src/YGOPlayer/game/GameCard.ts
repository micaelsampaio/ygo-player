import * as THREE from "three";
import { YGOEntity } from "../core/YGOEntity";
import type { YGODuel } from "../core/YGODuel";
import { Card, FieldZoneData } from "ygo-core";
import { HIDDEN_CARD_ID, YGOGameUtils } from "ygo-core";
import { challengeMark } from "../domain/readable-card";
import { GameCardStats } from "./GameCardStats";
import { CardMaterial, CardTransparentOverlay } from "./materials/game-card-material";
import {
  buildCardFaceMaterials,
  disposeCardMaterials,
  getCardColorMaterial,
  getCardGeometry,
  getCardPlaneGeometry,
} from "./materials/card-mesh-resources";

export class GameCard extends YGOEntity {
  private duel: YGODuel;
  private player: number | undefined;
  public cardReference!: Card;

  private transparentCard: THREE.Mesh | undefined;
  private cardStats: GameCardStats | undefined;
  private hasStats: boolean;
  private withholdFace: boolean | "always";
  private zoneData: FieldZoneData | undefined;
  /** Materials created by this card (front/back faces); the shared edge material is not included. */
  private ownedMaterials: THREE.Material[] = [];
  /**
   * The card id the faces were drawn for. With hidden information the client
   * turns a placeholder into the real card in place (ygo-core
   * revealHiddenCard: same Card object, new id), so the reference alone
   * can't tell the faces are stale.
   */
  private facesId: number | undefined;

  constructor({
    duel,
    card,
    player,
    stats = true,
    withholdFace = false,
  }: {
    duel: YGODuel
    card?: Card
    player?: number
    stats?: boolean
    /**
     * A card in its zone: no picture is asked for while a challenge keeps it hidden (facesFor).
     * "always": a hidden card on its way to a hand, which has no position there.
     */
    withholdFace?: boolean | "always"
  }) {
    super();

    this.duel = duel;
    this.player = player;
    this.hasStats = stats;
    this.withholdFace = withholdFace;

    // Placeholder faces until setCard runs; geometry and placeholders are shared by all cards.
    const materials = buildCardFaceMaterials(getCardColorMaterial(0xff00ff), getCardColorMaterial(0xff0000));

    this.gameObject = new THREE.Mesh(getCardGeometry(), materials);

    this.duel.core.scene.add(this.gameObject);

    if (card) this.setCard(card);
  }

  setCard(card: Card) {
    this.cardReference = card;
    this.facesId = this.facesFor(card);

    // A challenge's hidden card gets no picture until it is turned up: its address is the card's id.
    const frontTexture = this.facesId === HIDDEN_CARD_ID && card.id !== HIDDEN_CARD_ID
      ? this.duel.assets.getTexture(this.duel.fields[card.originalOwner || this.player || 0].settings.backCardPath)
      : this.duel.assets.getCardTexture(card);
    const backTexture = this.duel.assets.getTexture(this.duel.fields[card.originalOwner || this.player || 0].settings.backCardPath);
    const frontMaterial = new CardMaterial({ map: frontTexture }); // Front with texture
    const backMaterial = new THREE.MeshBasicMaterial({ map: backTexture }); // Back

    // The textures belong to the asset cache; only the materials wrapping them are ours.
    disposeCardMaterials(this.ownedMaterials);
    this.ownedMaterials = [frontMaterial, backMaterial];

    const mesh = this.gameObject as THREE.Mesh;
    mesh.material = buildCardFaceMaterials(frontMaterial, backMaterial);

    this.gameObject.name = "FIELD_CARD" + card.name;
  }

  /** The id whose face is drawn: none for a face-down card a challenge keeps hidden. */
  private facesFor(card: Card): number {
    if (this.withholdFace === "always") return HIDDEN_CARD_ID;
    return this.withholdFace && card.known === false && YGOGameUtils.isFaceDown(card) ? HIDDEN_CARD_ID : card.id;
  }

  /**
   * Redraws the faces when the card became another one in place (an
   * opponent's face-down card revealed by its activation or flip): without
   * this it turns face-up still showing the placeholder. True if redrawn.
   * `reveal`: it goes to the Graveyard, where everybody reads it, whatever its position says.
   */
  syncFaces({ reveal = false } = {}): boolean {
    if (reveal) this.withholdFace = false;
    const card = this.cardReference;
    if (!card || this.facesFor(card) === this.facesId) return false;
    this.setCard(card);
    return true;
  }

  public updateCardStats(zoneData: FieldZoneData) {

    this.zoneData = zoneData;

    this.syncFaces();
    this.updateTransparentCard();

    if (!this.hasStats) return;

    if (YGOGameUtils.isSpellTrap(this.cardReference) && (zoneData.zone === "S" || zoneData.zone === "F")) {
      if (this.cardStats) this.cardStats.hide();
      return;
    }

    if (!this.cardStats) {
      this.cardStats = new GameCardStats({
        card: this.cardReference,
        duel: this.duel,
        parent: this.gameObject,
      });
      this.cardStats.card = this.cardReference;
      this.cardStats.duel = this.duel;
      this.cardStats.parent = this.gameObject;
    }

    if (zoneData.zone === "S" || zoneData.zone === "F") {
      this.cardStats.hide();
      return;
    }

    if (YGOGameUtils.isFaceDown(this.cardReference)) {
      this.cardStats.hide();
    } else {
      this.cardStats.show();
    }

    this.cardStats.render();
  }

  private challengeMark(): boolean | undefined {
    const at = this.zoneData;
    if (!at || !this.cardReference) return undefined;
    return challengeMark(this.duel, this.cardReference, YGOGameUtils.createZone(at.zone, at.player, at.zoneIndex), this.cardReference.position);
  }

  /** The player's "see-through face-down cards" setting; a challenge's known card always looks known. */
  private isSeeThrough(): boolean {
    return this.duel.settings.getShowFaceDownCardsTransparent() || this.challengeMark() === true;
  }

  private updateTransparentCard() {

    if (!this.isSeeThrough()) return;

    if (this.transparentCard) {
      return this.showTransparentCard();
    };

    // Asks for the card's picture: only for a viewer who may see it.
    if (!this.cardReference || !YGOGameUtils.isFaceDown(this.cardReference) || !this.canViewCard()) {
      return;
    }

    const card = this.cardReference;
    const frontTexture = this.duel.assets.getCardTexture(card);
    const backTexture = this.duel.assets.getTexture(this.duel.fields[card.originalOwner].settings.backCardPath);

    const transparentMaterial = new CardTransparentOverlay({
      map: frontTexture,
      backTexture: backTexture,
      opacity: 0.8,
      transparent: true,
      animationDuration: 2.5,
      minOpacity: 0.65,
      maxOpacity: 1
    });

    this.gameObject.visible = false;

    this.transparentCard = new THREE.Mesh(getCardPlaneGeometry(), transparentMaterial);
    this.duel.core.scene.add(this.transparentCard);

    this.showTransparentCard();
  }

  public updateTransparentCardsState(status: boolean) {
    if (!status) {
      this.showTransparentCard(); // hides it, unless this card is known to everyone
    } else {
      this.updateTransparentCard();
    }
  }

  private showTransparentCard() {
    if (!this.isSeeThrough()) {
      this.hideTransparentCard();
      return;
    };

    if (this.transparentCard) {
      if (this.cardReference && YGOGameUtils.isFaceDown(this.cardReference) && this.canViewCard()) {
        this.transparentCard.visible = true;
        this.gameObject.visible = false;

        this.transparentCard.scale.copy(this.gameObject.scale);
        this.transparentCard.position.copy(this.gameObject.position);
        this.transparentCard.rotation.copy(this.gameObject.rotation);
        this.transparentCard.rotateY(THREE.MathUtils.degToRad(180));
      } else {
        this.transparentCard.visible = false;
        this.gameObject.visible = true;
      }
    };
  }
  private hideTransparentCard() {
    if (this.transparentCard) {
      this.transparentCard.visible = false;
      this.gameObject.visible = true;
    };
  }

  public hideCardStats() {
    if (this.cardStats) this.cardStats.hide();
    this.hideTransparentCard();
  }

  public showCardStats() {
    if (this.cardStats) this.cardStats.show();
    this.showTransparentCard();
  }

  private destroyCardStats() {
    if (this.cardStats) {
      this.cardStats.destroy();
    }
  }

  private canViewCard() {
    if (!this.cardReference) return true;
    if (!YGOGameUtils.isFaceDown(this.cardReference)) return true;
    const mark = this.challengeMark();
    if (mark !== undefined) return mark;
    return this.zoneData && this.duel.fields[this.zoneData.player].settings.showCards;
  }

  destroy() {
    this.destroyCardStats();
    if (this.transparentCard) {
      this.duel.core.scene.remove(this.transparentCard);
      disposeCardMaterials(this.transparentCard.material);
      this.transparentCard = undefined;
    }
    disposeCardMaterials(this.ownedMaterials);
    this.ownedMaterials = [];
    this.duel.destroy(this);
  }
}
