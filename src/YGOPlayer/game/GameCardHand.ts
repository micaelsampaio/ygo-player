import * as THREE from "three";
import { YGOEntity } from "../core/YGOEntity";
import type { YGODuel } from "../core/YGODuel";
import { Card } from "ygo-core";
import { YGOUiElement } from "../types";
import { YGOMouseEvents } from "../core/components/YGOMouseEvents";
import { ActionCardHandMenu } from "../actions/ActionCardHandMenu";
import { CardMaterial } from "./materials/game-card-material";
import { cancelCardPreview, previewCardOnHover } from "./hover-preview";
import { cancelPendingMenu, openMenuAfterTap, positionPromptFor, pulseObject, quickActionFor, registerTap, runQuickAction } from "../ui/quick-action";
import {
  buildCardFaceMaterials,
  disposeCardMaterials,
  getCardColorMaterial,
  getCardGeometry,
} from "./materials/card-mesh-resources";
import { challengeMark, keepsCardsHidden, mayReadCard } from "../domain/readable-card";
import { HAND_RAISED_ORDER, HAND_RAISED_Z, handStackOrder } from "./hand-stack";

export class GameCardHand extends YGOEntity implements YGOUiElement {
  private duel: YGODuel;
  public card!: Card;
  /** The card id the faces were drawn for (see setCard). */
  private facesId: number | undefined;
  public handIndex: number;
  public position: THREE.Vector3;
  public isActive: boolean;
  public isUiElement: boolean = true;
  public isUiElementClick: boolean = true;
  public isUiElementHover: boolean = true;
  public isUiCardElement: boolean = true;
  public player: number;
  public isVisible: boolean;
  private startMouseClickTime: number;
  /** The card's layer in the hand at rest (Hand.render: handStackOrder of its on-screen slot). */
  public stackOrder: number = handStackOrder(0);

  private visibleFrontMaterial: THREE.Material | undefined;
  private hiddenFrontMaterial: THREE.Material | undefined;
  /** Materials created by this card (front/back faces); shared edge/placeholder materials are not included. */
  private ownedMaterials: THREE.Material[] = [];

  constructor({ duel, player }: { duel: YGODuel; player: number }) {
    super();

    this.duel = duel;

    // Placeholder faces until setCard runs; geometry and placeholders are shared by all cards.
    const materials = buildCardFaceMaterials(getCardColorMaterial(0x0000ff), getCardColorMaterial(0xff0000));
    this.handIndex = 0;
    this.gameObject = new THREE.Mesh(getCardGeometry(), materials);
    // The card's rest place in the hand (Hand.render sets it): a copy, never the object's own
    // position — hover lifts, drags and their slide back move the object and return it here.
    this.position = this.gameObject.position.clone();
    this.duel.core.scene.add(this.gameObject);
    this.duel.gameController.getComponent<YGOMouseEvents>("mouse_events")?.registerElement(this);
    this.isActive = false;
    this.player = player;
    this.isVisible = true;
    this.startMouseClickTime = -1;
    this.gameObject.userData.isUiCardElement = true;
    // Its highlight frame is layered with the hand's overlap (highlight-frame: isHandCardObject).
    this.gameObject.userData.handCard = true;
    this.gameObject.renderOrder = this.stackOrder;
  }

  onMouseClick?(event: MouseEvent): void {
    if (!this.isUiElementClick) return;

    if (!this.isVisible) return;

    event.preventDefault();
    event.stopPropagation();

    if (this.startMouseClickTime + 1000 < Date.now()) {
      this.setActive(false);
      return;
    };

    // Assisted Mode: the second click of a double-click picks the card for an effect's choice, or
    // runs its quick action (ui/quick-action.ts); with neither, its menu stays open.
    if (registerTap(this.duel, this, event)) {
      if (this.duel.assistController.promptDoublePick?.({ kind: "hand", player: this.player, code: this.card.id })) return;
      const row = quickActionFor(this.duel, this.card, this.handZone(), "hand", this.player);
      if (row) {
        runQuickAction(this.duel, row, { fromHand: this.card.id });
        pulseObject(this.gameObject);
        return;
      }
      cancelPendingMenu(this.duel);
      this.openMenu(event);
      return;
    }

    if (this.duel.assistController.handPick?.(this.player, this.card.id)) return;

    const action = this.duel.actionManager.getAction<ActionCardHandMenu>("card-hand-menu");

    if (this.duel.actionManager.action === action && action.data.card === this.card) {
      cancelPendingMenu(this.duel);
      this.duel.actionManager.clearAction();
      return;
    }

    // A card with a quick action waits out the double-click window before opening its menu.
    const card = this.card;
    const hasQuickAction = !!quickActionFor(this.duel, card, this.handZone(), "hand", this.player) || positionPromptFor(this.duel, card?.id);
    openMenuAfterTap(this.duel, hasQuickAction, () => {
      if (this.isVisible && this.card === card) this.openMenu(event);
    });
  }

  /** The hand zone id the card menu reads ("H-2", "H2-1"). */
  private handZone(): string {
    return `H${this.player === 1 ? "2" : ""}-${this.handIndex + 1}`;
  }

  /** Opens this card's menu (a click on it; a drop that could mean more than one move). */
  openMenu(event: MouseEvent): void {
    const action = this.duel.actionManager.getAction<ActionCardHandMenu>("card-hand-menu");
    this.duel.gameActions.setSelectedCard({
      player: this.player,
      card: this.card,
      zone: this.handZone(),
    })

    if (this.duel.config.autoChangePlayer) {
      this.duel.setActivePlayer(this.player);
    }

    action.setData({
      duel: this.duel,
      card: this.card,
      cardInHand: this,
      index: this.handIndex,
      player: this.player,
      mouseEvent: event,
    });
    this.duel.actionManager.setAction(action);
  }

  /** The card's rest layer in the hand; a raised (hovered / selected) card keeps its raise. */
  setStackSlot(slot: number) {
    this.stackOrder = handStackOrder(slot);
    if (this.gameObject.renderOrder !== HAND_RAISED_ORDER) this.gameObject.renderOrder = this.stackOrder;
  }

  /** Back to the card's own layer in the hand (after a hover, a selection or a drag). */
  resetLayer() {
    this.gameObject.renderOrder = this.stackOrder;
  }

  /** The raised card comes above its neighbours, its frame with it (call after placing it at its rest position). */
  private raiseLayer() {
    this.gameObject.renderOrder = HAND_RAISED_ORDER;
    this.gameObject.position.z = this.position.z + HAND_RAISED_Z;
  }

  onMouseEnter?(event: MouseEvent): void {
    if (!this.isVisible) return;
    if (!this.isUiElementHover) return;
    if (!this.card) return;
    this.gameObject.position.copy(this.position);
    this.raiseLayer();
    this.gameObject.position.y += this.duel.perspective.isPlayerPOV(this.card.owner) ? 0.3 : -0.3;
    // An opponent's hand only shows when their cards are visible to you.
    if (this.duel.perspective.isPlayerPOV(this.card.owner) || this.duel.fields[this.player].settings.showCards) {
      previewCardOnHover(this.duel, this.player, this.card, this.handZone());
    }
  }

  onMouseLeave?(event: MouseEvent): void {
    cancelCardPreview();
    if (!this.isVisible) return;
    if (this.isActive) return;
    if (!this.isUiElementHover) return;
    this.resetLayer();
    this.gameObject.position.copy(this.position);
  }

  readableCard(): Card | null {
    return this.isVisible && mayReadCard(this.duel, this.card, this.handZone()) ? this.card : null;
  }

  onMouseDown?(event: MouseEvent): void {
    if (!this.isVisible) return;
    this.startMouseClickTime = Date.now();
    this.duel.events.dispatch("on-card-mouse-down", { card: this.readableCard(), event });
  }

  onMouseUp?(event: MouseEvent): void {
    if (!this.isVisible) return;
    this.duel.events.dispatch("on-card-mouse-up", { card: this.card, event });
  }

  setCard(card: Card) {
    // Compared with the id the faces were drawn for, not this.card.id: a hidden card is
    // revealed in place (same Card object, new id), and its faces must follow.
    if (card && this.facesId === card.id) {
      this.card = card;
      return;
    }

    this.card = card;
    this.facesId = card.id;

    this.gameObject.name = `HAND_CARD_${this.card.name}`;

    const backTexture = this.duel.assets.getTexture(this.duel.fields[card?.originalOwner || this.player || 0].settings.backCardPath);
    const backMaterial = new THREE.MeshBasicMaterial({ map: backTexture }); // Back

    // The textures belong to the asset cache; only the materials wrapping them are ours.
    disposeCardMaterials(this.ownedMaterials);
    this.ownedMaterials = [backMaterial];

    this.visibleFrontMaterial = undefined;
    // What a viewer who may not see this hand looks at: the card back, as on the other side.
    this.hiddenFrontMaterial = backMaterial;

    const mesh = this.gameObject as THREE.Mesh;
    mesh.material = buildCardFaceMaterials(this.isFaceWithheld() ? backMaterial : this.frontMaterial(), backMaterial);
  }

  /** The card's own picture, asked for on first use. */
  private frontMaterial(): THREE.Material {
    if (!this.visibleFrontMaterial) {
      this.visibleFrontMaterial = new CardMaterial({ map: this.duel.assets.getCardTexture(this.card) });
      this.ownedMaterials.push(this.visibleFrontMaterial);
    }
    return this.visibleFrontMaterial;
  }

  /** A challenge that hides cards: no picture is asked for of a hand card this viewer may not see. */
  private isFaceWithheld(): boolean {
    if (!keepsCardsHidden(this.duel)) return false;
    return !this.duel.fields[this.player].settings.showCards || challengeMark(this.duel, this.card, this.handZone(), undefined) === false;
  }

  /**
   * Redraws the faces when the card became another one in place (an
   * opponent's hidden hand card revealed by its activation): the activation
   * plays on this card before the hand is next rendered, so without this it
   * shows the placeholder's face. True if redrawn.
   */
  syncFaces(): boolean {
    const card = this.card;
    if (!card || card.id === this.facesId) return false;
    this.setCard(card);
    this.updateMaterial();
    return true;
  }

  updateMaterial() {

    if (!this.card) return;

    const mesh = this.gameObject as THREE.Mesh;
    if (!Array.isArray(mesh.material) || !this.hiddenFrontMaterial) return;
    const front = this.isVisible && !this.isFaceWithheld() ? this.frontMaterial() : this.hiddenFrontMaterial;
    mesh.material[4] = front;
  }

  setActive(status: boolean) {
    if (status) {
      this.isActive = status;
      this.gameObject.position.copy(this.position);
      this.raiseLayer();
      this.gameObject.position.y += this.duel.perspective.isPlayerPOV(this.card.owner) ? 0.3 : -0.3;
    } else {
      this.isActive = status;
      this.resetLayer();
      this.gameObject.position.copy(this.position);
    }
  }

  setIsVisible(visible: boolean) {

    if (this.isVisible !== visible) {
      this.isVisible = visible;
      this.updateMaterial();
    }
  }

  destroy() {
    disposeCardMaterials(this.ownedMaterials);
    this.ownedMaterials = [];
    this.visibleFrontMaterial = undefined;
    this.hiddenFrontMaterial = undefined;
    this.duel.destroy(this);
  }
}
