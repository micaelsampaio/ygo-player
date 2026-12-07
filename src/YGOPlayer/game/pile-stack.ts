import * as THREE from "three";
import { CARD_DEPTH, CARD_HEIGHT_SIZE, CARD_RATIO } from "../constants";

/**
 * A Deck / Extra Deck pile drawn as one solid body plus its top card (item 33).
 *
 * A pile is up to 60 GameBackCard boxes stacked CARD_DEPTH apart, and every
 * box costs 6 WebGL draw calls: two full decks and two Extra Decks were about
 * 600 of the ~800 calls of a frame. The cards under the top one only ever show
 * their grey edges, and those edges touch (the step equals the card depth), so
 * one grey box of the same size draws the same pixels.
 *
 * The per-card objects stay as they were: `visible` still means "this card is
 * in the pile" (every reader of the pile counts on it), and the shuffle moves
 * them one by one. Collapsed, the cards under the top one only leave the
 * camera's layer (HIDDEN_LAYER); expanded (a shuffle), every card is drawn as
 * before and the body is hidden.
 */
export const HIDDEN_LAYER = 31;
/** Gap between two cards of a pile (Deck / ExtraDeck place them this far apart). */
export const PILE_STEP = 0.02;
/** An expansion (a shuffle) that never got its collapse ends after this long. */
const EXPAND_TIMEOUT_MS = 5000;

const EDGE_COLOR = 0xb5b5b5;
let bodyGeometry: THREE.BoxGeometry | undefined;
let bodyMaterial: THREE.MeshBasicMaterial | undefined;

function sharedBody(): { geometry: THREE.BoxGeometry; material: THREE.MeshBasicMaterial } {
  if (!bodyGeometry) {
    const height = CARD_HEIGHT_SIZE, width = height / CARD_RATIO;
    bodyGeometry = new THREE.BoxGeometry(width, height, 1);
  }
  if (!bodyMaterial) bodyMaterial = new THREE.MeshBasicMaterial({ color: EDGE_COLOR });
  return { geometry: bodyGeometry, material: bodyMaterial };
}

export class PileStack {
  public readonly body: THREE.Mesh;
  private expandedAt: number | null = null;

  constructor(parent: THREE.Object3D, private readonly cards: () => readonly THREE.Object3D[], private readonly now: () => number = () => performance.now()) {
    const { geometry, material } = sharedBody();
    this.body = new THREE.Mesh(geometry, material);
    this.body.name = "PILE_STACK_BODY";
    this.body.visible = false;
    parent.add(this.body);
  }

  /** Cards in the pile (the visible ones are always its first ones). */
  private count(): number {
    let n = 0;
    for (const card of this.cards()) if (card.visible) n++;
    return n;
  }

  get expanded(): boolean {
    if (this.expandedAt !== null && this.now() - this.expandedAt > EXPAND_TIMEOUT_MS) this.expandedAt = null;
    return this.expandedAt !== null;
  }

  /** Every card drawn on its own (the shuffle moves them). */
  expand() {
    this.expandedAt = this.now();
    this.update();
  }

  /** Back to the body plus the top card. */
  collapse() {
    this.expandedAt = null;
    this.update();
  }

  /** Lays the pile out for its current size; call after any change to which cards are visible. */
  update() {
    const cards = this.cards();
    const n = this.count();
    const collapsed = !this.expanded && n > 2;
    for (let i = 0; i < cards.length; i++) {
      const hide = collapsed && i < n - 1;
      if (hide) cards[i].layers.set(HIDDEN_LAYER);
      else cards[i].layers.set(0);
    }
    this.body.visible = collapsed;
    if (!collapsed) return;
    // From the bottom of the first card to the bottom of the top one.
    const first = cards[0];
    const thickness = (n - 1) * PILE_STEP;
    this.body.quaternion.copy(first.quaternion);
    this.body.position.set(first.position.x, first.position.y, first.position.z - CARD_DEPTH / 2 + thickness / 2);
    this.body.scale.set(1, 1, thickness);
  }
}
