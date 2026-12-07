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
 * camera's layer (HIDDEN_LAYER); expanded (a shuffle), every card is drawn and
 * the body is hidden.
 *
 * Expanded, the cards are drawn by one InstancedMesh (`swarm`) that copies their
 * transforms at each render: 3 calls for the whole pile instead of 3 per card.
 * A shuffle of a 40-card deck was +100 calls for its 0.6 s, the duel's highest
 * frames (item 33 peaks). The cards themselves leave the camera's layer, but
 * keep `userData.drawnInstanced`, so the render-on-demand check still sees them move.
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

/** Set on a card drawn by its pile's swarm: off the camera's layer, but its moves still count as changes. */
export const DRAWN_INSTANCED = "drawnInstanced";

export class PileStack {
  public readonly body: THREE.Mesh;
  private expandedAt: number | null = null;
  /** The expanded pile's cards in one draw; made at the first expansion. */
  private swarmMesh: THREE.InstancedMesh | null = null;

  constructor(private readonly parent: THREE.Object3D, private readonly cards: () => readonly THREE.Object3D[], private readonly now: () => number = () => performance.now()) {
    const { geometry, material } = sharedBody();
    this.body = new THREE.Mesh(geometry, material);
    this.body.name = "PILE_STACK_BODY";
    this.body.visible = false;
    parent.add(this.body);
  }

  /** The instanced copy of the expanded pile (null before the first expansion). */
  get swarm(): THREE.InstancedMesh | null {
    return this.swarmMesh;
  }

  /**
   * The cards share the pile's parent (the scene), so their local matrices place the
   * instances. The matrices are copied when the scene updates its world matrices, at the
   * start of each render, so a frame shows the cards where they are in that frame.
   */
  private ensureSwarm(template: THREE.Mesh): THREE.InstancedMesh {
    if (this.swarmMesh) return this.swarmMesh;
    const swarm = new THREE.InstancedMesh(template.geometry, template.material, this.cards().length);
    swarm.name = "PILE_STACK_SWARM";
    // The instances move about: the mesh's own bounds (its first instances) would cull them wrongly.
    swarm.frustumCulled = false;
    swarm.visible = false;
    swarm.count = 0;
    const updateMatrixWorld = swarm.updateMatrixWorld.bind(swarm);
    swarm.updateMatrixWorld = (force?: boolean) => {
      updateMatrixWorld(force);
      if (swarm.visible) this.syncSwarm();
    };
    this.parent.add(swarm);
    this.swarmMesh = swarm;
    return swarm;
  }

  /** Copies the visible cards' transforms (and their look) into the swarm. */
  syncSwarm() {
    const swarm = this.swarmMesh;
    if (!swarm) return;
    const cards = this.cards();
    let k = 0;
    for (const card of cards) {
      if (!card.visible) continue;
      if (card.matrixAutoUpdate) card.updateMatrix();
      swarm.setMatrixAt(k++, card.matrix);
    }
    swarm.count = k;
    swarm.instanceMatrix.needsUpdate = true;
    const first = cards[0] as THREE.Mesh | undefined;
    if (first?.material) swarm.material = first.material;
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
    const expanded = this.expanded;
    const collapsed = !expanded && n > 2;
    // Expanded, the swarm draws the cards (it needs them to be meshes, as GameBackCards are).
    const swarm = expanded && n > 0 && (cards[0] as THREE.Mesh).isMesh ? this.ensureSwarm(cards[0] as THREE.Mesh) : null;
    for (let i = 0; i < cards.length; i++) {
      const hide = swarm !== null || (collapsed && i < n - 1);
      if (hide) cards[i].layers.set(HIDDEN_LAYER);
      else cards[i].layers.set(0);
      if (swarm) cards[i].userData[DRAWN_INSTANCED] = true;
      else delete cards[i].userData[DRAWN_INSTANCED];
    }
    if (this.swarmMesh) {
      this.swarmMesh.visible = swarm !== null;
      if (swarm) this.syncSwarm();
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
