import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { Card } from "ygo-core";

// The card shaders read the shared clock uniform; the real core module pulls in the renderer.
vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));

import { GameHand } from "./Hand";
import { GameCardHand } from "./GameCardHand";
import { HAND_DRAG_ORDER, HAND_RAISED_ORDER, handLayerZ, handStackOrder } from "./hand-stack";
import { CARD_DEPTH } from "../constants";
import { createHighlightFrame, HAND_GLOW_REACH, HIGHLIGHT_COLOR, placeHighlightFrame } from "./meshes/highlight-frame";
import type { YGODuel } from "../core/YGODuel";

const makeCard = (id: number) => ({ id, name: `card-${id}`, originalOwner: 0, owner: 0, images: { small_url: `${id}.jpg` } }) as unknown as Card;

/** A duel with one hand of `n` cards laid out by the real GameHand.render. */
function handOf(n: number, { mobile = false } = {}) {
  const textures = new Map<string, THREE.Texture>();
  const getTexture = (url: string) => {
    if (!textures.has(url)) textures.set(url, new THREE.Texture());
    return textures.get(url)!;
  };
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
  camera.position.set(0, 0, 30);
  const scene = new THREE.Scene();
  const cards: GameCardHand[] = [];
  const duel = {
    core: { scene, events: { on: () => {} }, isMobileLayout: mobile },
    camera,
    assets: { getTexture, getCardTexture: (c: { images: { small_url: string } }) => getTexture(c.images.small_url) },
    fields: [{ settings: { backCardPath: "back.jpg", showCards: true }, hand: { cards, getCard: (i: number) => cards[i] } }],
    settings: { getShowFaceDownCardsTransparent: () => false },
    gameController: { getComponent: () => undefined },
    perspective: { isPlayerPOV: () => true },
    destroy: vi.fn(),
  } as unknown as YGODuel;
  for (let i = 0; i < n; i++) {
    const c = new GameCardHand({ duel, player: 0 });
    c.setCard(makeCard(i + 1));
    c.handIndex = i;
    cards.push(c);
  }
  const hand = new GameHand(duel, 0);
  hand.render();
  scene.updateMatrixWorld(true);
  return { duel, scene, cards, hand };
}

/** three.js's draw order: the opaque pass (by renderOrder) before the transparent one. */
function drawOrder(objects: THREE.Mesh[]): THREE.Mesh[] {
  const pass = (o: THREE.Mesh) => ((o.material as THREE.Material).transparent ? 1 : 0);
  return [...objects].sort((a, b) => pass(a) - pass(b) || a.renderOrder - b.renderOrder);
}

describe("hand layers and glow (item 53)", () => {
  for (const n of [8, 10]) {
    it(`${n} overlapping cards: each frame draws after its card and before the card that covers it`, () => {
      const { scene, cards } = handOf(n);
      // The hand overlaps: the next card starts before this one ends.
      const width = 3.75 / 1.46;
      expect(cards[1].gameObject.position.x - cards[0].gameObject.position.x).toBeLessThan(width);
      cards.forEach((c, i) => expect(c.gameObject.renderOrder).toBe(handStackOrder(i)));

      // Every card glows, gold and a second colour mixed: the layering, not the colour, keeps them apart.
      const frames = cards.map((c, i) => {
        const frame = createHighlightFrame(c.gameObject, 1, i % 3 === 0 ? 0x4f8cff : HIGHLIGHT_COLOR);
        scene.add(frame);
        placeHighlightFrame(frame, c.gameObject);
        return frame;
      });
      const order = drawOrder([...cards.map((c) => c.gameObject as THREE.Mesh), ...frames]);
      const at = (o: THREE.Object3D) => order.indexOf(o as THREE.Mesh);
      for (let i = 0; i < n; i++) {
        const material = frames[i].material as THREE.ShaderMaterial;
        // Opaque pass + depth test: the covering card's pixels replace the frame's.
        expect(material.transparent).toBe(false);
        expect(material.depthTest).toBe(true);
        expect(material.depthWrite).toBe(false);
        expect(material.blending).toBe(THREE.CustomBlending);
        expect(at(frames[i])).toBeGreaterThan(at(cards[i].gameObject));
        if (i + 1 < n) expect(at(frames[i])).toBeLessThan(at(cards[i + 1].gameObject));
      }
    });
  }

  for (const [n, mobile] of [[8, false], [10, false], [8, true], [10, true]] as const) {
    it(`${n} cards${mobile ? " (mobile)" : ""}: the card above sits in front of the whole card below and of its frame`, () => {
      const { scene, cards } = handOf(n, { mobile });
      const half = CARD_DEPTH / 2;
      for (let i = 0; i + 1 < n; i++) {
        const below = cards[i].gameObject, above = cards[i + 1].gameObject;
        // No depth tie anywhere: the lower card's front face (and edges) are behind the upper card's back.
        expect(above.position.z - half).toBeGreaterThan(below.position.z + half);
        const frame = createHighlightFrame(below);
        scene.add(frame);
        placeHighlightFrame(frame, below);
        expect(frame.position.z).toBeGreaterThan(below.position.z + half);
        expect(frame.position.z).toBeLessThan(above.position.z - half);
      }
    });
  }

  it("a raised card sits in front of the whole hand, and back in its slot on release", () => {
    const { cards } = handOf(10);
    cards[2].setActive(true);
    expect(cards[2].gameObject.position.z - CARD_DEPTH / 2).toBeGreaterThan(Math.max(...cards.filter((_, i) => i !== 2).map((c) => c.gameObject.position.z + CARD_DEPTH / 2)));
    cards[2].setActive(false);
    expect(cards[2].gameObject.position.z).toBeCloseTo(cards[2].position.z, 10);
    expect(cards[2].gameObject.position.z).toBeCloseTo(6 + handLayerZ(2), 10);
  });

  it("a hand frame is a thin outline: its reach stays a small fraction of the card's exposed strip", () => {
    const { scene, cards } = handOf(10, { mobile: true });
    const frame = createHighlightFrame(cards[4].gameObject);
    scene.add(frame);
    const geometry = frame.geometry as THREE.PlaneGeometry;
    const box = new THREE.Box3().setFromBufferAttribute((cards[4].gameObject as THREE.Mesh).geometry.attributes.position as THREE.BufferAttribute);
    const cardWidth = box.max.x - box.min.x;
    expect(geometry.parameters.width).toBeCloseTo(cardWidth * cards[4].gameObject.scale.x + HAND_GLOW_REACH * 2, 5);
    const strip = cards[5].gameObject.position.x - cards[4].gameObject.position.x;
    expect(HAND_GLOW_REACH).toBeLessThan(strip * 0.1);
  });

  it("the raised (selected / hovered) card and its frame come above the whole hand, and go back on release", () => {
    const { scene, cards } = handOf(9);
    const frame = createHighlightFrame(cards[3].gameObject);
    scene.add(frame);
    cards[3].setActive(true);
    placeHighlightFrame(frame, cards[3].gameObject);
    expect(cards[3].gameObject.renderOrder).toBe(HAND_RAISED_ORDER);
    expect(frame.renderOrder).toBe(HAND_RAISED_ORDER + 1);
    expect(frame.renderOrder).toBeGreaterThan(Math.max(...cards.filter((_, i) => i !== 3).map((c) => c.gameObject.renderOrder)));
    expect(HAND_DRAG_ORDER).toBeGreaterThan(frame.renderOrder);

    cards[3].setActive(false);
    placeHighlightFrame(frame, cards[3].gameObject);
    expect(cards[3].gameObject.renderOrder).toBe(handStackOrder(3));
    expect(frame.renderOrder).toBe(handStackOrder(3) + 1);
  });

  it("a re-fan keeps a raised card raised and moves the others to their new slots", () => {
    const { cards, hand } = handOf(8);
    cards[2].setActive(true);
    cards.reverse();
    hand.render();
    expect(cards[0].gameObject.renderOrder).toBe(handStackOrder(0));
    expect(cards[5].gameObject.renderOrder).toBe(HAND_RAISED_ORDER);
    expect(cards[5].stackOrder).toBe(handStackOrder(5));
  });

  it("field frames keep the wide glow over the board; the chain rim can opt out of the hand layers", () => {
    const field = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.75, 0.02));
    const frame = createHighlightFrame(field);
    const material = frame.material as THREE.ShaderMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthTest).toBe(false);
    expect(frame.renderOrder).toBe(10);
    expect((frame.geometry as THREE.PlaneGeometry).parameters.width).toBeCloseTo(2.6 + 0.55 * 2, 5);

    const { cards } = handOf(8);
    const rim = createHighlightFrame(cards[0].gameObject, 0, HIGHLIGHT_COLOR, { layered: false });
    expect((rim.material as THREE.Material).transparent).toBe(true);
    expect(rim.renderOrder).toBe(10);
  });
});

describe("hand lookups and the raised card's direction", () => {
  it("finds a card by id when the zone has no index (zoneIndex below 0)", () => {
    const { cards, hand } = handOf(3);
    hand.cards = cards;
    expect(hand.getCardFromCardIdAnZoneIndex(2, -2)).toBe(cards[1]);
    expect(hand.getCardFromCardIdAnZoneIndex(2, 1)).toBe(cards[1]);
  });

  it("raises the card up for the player at the bottom, whichever seat that is", () => {
    const { duel, cards } = handOf(1);
    (duel.perspective as { isPlayerPOV: (p: number) => boolean }).isPlayerPOV = (p) => p === 1;
    const c = cards[0];
    (c.card as { owner: number; originalOwner: number }).owner = 1;
    (c.card as { owner: number; originalOwner: number }).originalOwner = 1;
    const y = c.position.y;
    c.setActive(true);
    expect(c.gameObject.position.y).toBeCloseTo(y + 0.3);
  });
});
