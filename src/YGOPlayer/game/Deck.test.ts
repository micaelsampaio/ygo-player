import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { YGODuel } from "../core/YGODuel";
import { YGOTaskSequence } from "../core/components/tasks/YGOTaskSequence";
import { Deck } from "./Deck";
import { HIDDEN_LAYER, PILE_STEP } from "./pile-stack";
import { CARD_DEPTH } from "../constants";

/** What the Deck touches: the scene, textures, mouse events, actions and the core field. */
function fakeDuel({ deckSize = 40, autoChangePlayer = false, hidden = false, room = "", engine = false, gameMode = "DUEL" } = {}) {
  const scene = new THREE.Scene();
  const registerElement = vi.fn();
  const setAction = vi.fn();
  const clearAction = vi.fn();
  const dispatch = vi.fn();
  const setActivePlayer = vi.fn();
  const mainDeck = Array.from({ length: deckSize }, (_, i) => ({ id: hidden ? 0 : 1000 + i }));
  const duel = {
    core: { scene },
    assets: { getTexture: () => new THREE.Texture() },
    perspective: { isPlayerPOV: (player: number) => player === 0 },
    gameController: { getComponent: () => ({ registerElement }) },
    actionManager: { setAction, clearAction },
    events: { dispatch },
    config: { autoChangePlayer, gameMode },
    setActivePlayer,
    serverActions: room ? { room: { id: () => room } } : undefined,
    ygo: { options: engine ? { assistedMode: true, botDuel: true } : {}, getField: () => ({ mainDeck: new Array(deckSize) }), state: { fields: [{ mainDeck }, { mainDeck }] } },
  } as unknown as YGODuel;
  return { duel, scene, registerElement, setAction, clearAction, dispatch, setActivePlayer };
}

const position = new THREE.Vector3(-8, -6, 0);
const newDeck = (duel: YGODuel, player = 0) => new Deck({ duel, player, zone: player === 0 ? "D" : "D2", position, backCardPath: "back.png" });

describe("Deck", () => {
  it("builds a 60-card pile on top of its click area", () => {
    const { duel, scene, registerElement } = fakeDuel();
    const deck = newDeck(duel);
    expect(scene.children).toContain(deck.gameObject);
    // The click area, 60 cards and the pile's body (game/pile-stack.ts).
    expect(scene.children).toHaveLength(62);
    expect(registerElement).toHaveBeenCalledWith(deck);
    expect(deck.getDeckSize()).toBe(60);
  });

  it("shows as many cards as the core deck holds", () => {
    const { duel } = fakeDuel({ deckSize: 33 });
    const deck = newDeck(duel);
    deck.updateDeck();
    expect(deck.getDeckSize()).toBe(33);
    deck.updateDeck(5);
    expect(deck.getDeckSize()).toBe(5);
  });

  it("the top card is the transform to draw from; an empty deck falls back to the pile itself", () => {
    const { duel } = fakeDuel({ deckSize: 0 });
    const deck = newDeck(duel);
    deck.updateDeck(3);
    const top = deck.getCardTransform();
    expect(top).not.toBe(deck.gameObject);
    expect(top.position.z).toBeCloseTo(2 * 0.02);

    deck.updateDeck();
    expect(deck.getDeckSize()).toBe(0);
    expect(deck.getCardTransform()).toBe(deck.gameObject);
  });

  it("turns the opponent's cards around", () => {
    const { duel } = fakeDuel();
    const own = newDeck(duel, 0).getCardTransform();
    const opponent = newDeck(duel, 1).getCardTransform();
    expect(Math.round(THREE.MathUtils.radToDeg(own.rotation.z))).toBe(-15);
    // The opponent's cards are the same pile turned half around its own Z axis.
    const halfTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
    expect(opponent.quaternion.angleTo(own.quaternion.clone().multiply(halfTurn))).toBeLessThan(1e-6);
  });

  it("a right click opens the deck menu, switching the active player when configured to", () => {
    const { duel, setAction, setActivePlayer } = fakeDuel({ autoChangePlayer: true });
    const deck = newDeck(duel, 1);
    const event = {} as MouseEvent;
    deck.onMouseContextMenu(event);
    expect(setActivePlayer).toHaveBeenCalledWith(1);
    const action = setAction.mock.calls[0][0];
    expect(action.eventType).toBe("deck-menu");
    expect(action.eventData).toEqual({ duel, deck, mouseEvent: event });
  });

  it("manual duel: a tap opens the deck's menu (Draw is in it), whatever the deck shows", () => {
    for (const options of [{}, { hidden: true, room: "r1" }]) {
      const { duel, setAction, dispatch } = fakeDuel(options);
      newDeck(duel).onMouseClick({} as MouseEvent);
      expect(setAction.mock.calls[0][0].eventType).toBe("deck-menu");
      expect(dispatch).not.toHaveBeenCalled();
    }
  });

  it("a replay's left click still opens the pile", () => {
    const { duel, setAction, dispatch } = fakeDuel({ gameMode: "REPLAY" });
    newDeck(duel).onMouseClick({} as MouseEvent);
    expect(setAction).not.toHaveBeenCalled();
    expect(dispatch.mock.calls[0][1].type).toBe("view-main-deck");
  });

  it("the engine draws for you: a left click opens the deck at once, no menu in between (item 37)", () => {
    const { duel, setAction, clearAction, dispatch } = fakeDuel({ engine: true });
    const deck = newDeck(duel);
    deck.onMouseClick({} as MouseEvent);
    expect(setAction).not.toHaveBeenCalled();
    expect(clearAction).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith("toggle-ui-menu", { group: "game-popup", type: "view-main-deck", data: { duel, deck } });
  });

  it("a hidden deck: a left click searches your own through the server, else opens the menu", () => {
    const own = fakeDuel({ hidden: true, room: "r1", engine: true });
    newDeck(own.duel, 0).onMouseClick({} as MouseEvent);
    expect(own.dispatch).toHaveBeenCalledWith("toggle-ui-menu", { group: "game-popup", type: "deck-search", data: {} });
    expect(own.setAction).not.toHaveBeenCalled();

    const theirs = fakeDuel({ hidden: true, room: "r1", engine: true });
    newDeck(theirs.duel, 1).onMouseClick({} as MouseEvent);
    expect(theirs.dispatch).not.toHaveBeenCalled();
    expect(theirs.setAction.mock.calls[0][0].eventType).toBe("deck-menu");
  });

  it("ignores the mouse when the player can't control it", () => {
    const { duel, setAction } = fakeDuel();
    const deck = newDeck(duel);
    deck.canInteract = false;
    deck.onMouseClick({} as MouseEvent);
    deck.onMouseContextMenu({} as MouseEvent);
    deck.onMouseEnter();
    expect(setAction).not.toHaveBeenCalled();
    expect(deck.gameObject.children[0].visible).toBe(false);

    deck.canInteract = true;
    deck.onMouseEnter();
    expect(deck.gameObject.children[0].visible).toBe(true);
    deck.onMouseLeave();
    expect(deck.gameObject.children[0].visible).toBe(false);
  });

  it("a shuffle moves the cards out and back to where they were", () => {
    const { duel } = fakeDuel();
    const deck = newDeck(duel);
    deck.updateDeck(10);
    const before = deck.getCardTransform().position.clone();
    const sequence = deck.createShuffleAnimation({ sequence: new YGOTaskSequence() });

    sequence.start();
    for (let i = 0; i < 100 && !sequence.isCompleted(); ++i) sequence.update(0.05);

    expect(sequence.isCompleted()).toBe(true);
    expect(deck.getCardTransform().position.distanceTo(before)).toBeLessThan(1e-6);
  });

  it("an empty deck has nothing to shuffle", () => {
    const { duel } = fakeDuel({ deckSize: 0 });
    const deck = newDeck(duel);
    deck.updateDeck();
    const sequence = new YGOTaskSequence();
    const add = vi.spyOn(sequence, "add");
    expect(deck.createShuffleAnimation({ sequence })).toBe(sequence);
    expect(add).not.toHaveBeenCalled();
  });

  describe("drawn as one body plus its top card (item 33)", () => {
    const onCamera = (o: THREE.Object3D) => o.visible && o.layers.test(new THREE.Layers());
    const cardsOf = (scene: THREE.Scene, deck: Deck) => scene.children.filter((o) => o !== deck.gameObject && o !== deck.stack.body && o !== deck.stack.swarm);

    it("only the top card and the body are on the camera's layer", () => {
      const { duel, scene } = fakeDuel({ deckSize: 33 });
      const deck = newDeck(duel);
      deck.updateDeck();
      const cards = cardsOf(scene, deck);
      expect(cards.filter((c) => c.visible)).toHaveLength(33);
      expect(cards.filter(onCamera)).toEqual([deck.getCardTransform()]);
      expect(cards.slice(0, 32).every((c) => c.layers.isEnabled(HIDDEN_LAYER))).toBe(true);
      expect(deck.stack.body.visible).toBe(true);
      expect(deck.getDeckSize()).toBe(33);
    });

    it("the body fills the pile from the first card's bottom to the top card's bottom", () => {
      const { duel, scene } = fakeDuel({ deckSize: 10 });
      const deck = newDeck(duel);
      deck.updateDeck();
      const first = cardsOf(scene, deck)[0];
      const body = deck.stack.body;
      expect(body.scale.z).toBeCloseTo(9 * PILE_STEP);
      expect(body.position.z - body.scale.z / 2).toBeCloseTo(first.position.z - CARD_DEPTH / 2);
      expect(body.position.z + body.scale.z / 2).toBeCloseTo(deck.getCardTransform().position.z - CARD_DEPTH / 2);
      expect(body.quaternion.angleTo(first.quaternion)).toBeLessThan(1e-6);
    });

    it("follows the pile's size: a draw, a mill, a deck that runs out", () => {
      const { duel, scene } = fakeDuel({ deckSize: 40 });
      const deck = newDeck(duel);
      deck.updateDeck();
      deck.updateDeck(35); // a draw of five
      expect(cardsOf(scene, deck).filter(onCamera)).toEqual([deck.getCardTransform()]);
      expect(deck.stack.body.scale.z).toBeCloseTo(34 * PILE_STEP);
      deck.updateDeck(2); // small piles are just their cards
      expect(deck.stack.body.visible).toBe(false);
      expect(cardsOf(scene, deck).filter(onCamera)).toHaveLength(2);
      deck.updateDeck(1);
      expect(deck.stack.body.visible).toBe(false);
      expect(cardsOf(scene, deck).filter(onCamera)).toEqual([deck.getCardTransform()]);
    });

    it("a shuffle draws every card while they move (as one instanced mesh), then the body again", () => {
      const { duel, scene } = fakeDuel();
      const deck = newDeck(duel);
      deck.updateDeck(20);
      const sequence = deck.createShuffleAnimation({ sequence: new YGOTaskSequence() });
      sequence.start();
      sequence.update(0.05);
      expect(deck.stack.body.visible).toBe(false);
      const swarm = deck.stack.swarm!;
      expect(onCamera(swarm)).toBe(true);
      expect(swarm.count).toBe(20);
      expect(cardsOf(scene, deck).filter(onCamera)).toHaveLength(0);
      for (let i = 0; i < 100 && !sequence.isCompleted(); ++i) sequence.update(0.05);
      expect(sequence.isCompleted()).toBe(true);
      expect(deck.stack.body.visible).toBe(true);
      expect(swarm.visible).toBe(false);
      expect(cardsOf(scene, deck).filter(onCamera)).toEqual([deck.getCardTransform()]);
      expect(cardsOf(scene, deck).some((c) => c.userData.drawnInstanced)).toBe(false);
      // After the shuffle (and after an undo that resizes it) the pile is whole again.
      deck.updateDeck(25);
      expect(deck.getDeckSize()).toBe(25);
      expect(deck.stack.body.scale.z).toBeCloseTo(24 * PILE_STEP);
    });

    it("the swarm puts each visible card where it is at render time, with the card's look", () => {
      const { duel, scene } = fakeDuel({ deckSize: 12 });
      const deck = newDeck(duel, 1);
      deck.updateDeck();
      deck.stack.expand();
      const cards = cardsOf(scene, deck).filter((c) => c.visible) as THREE.Mesh[];
      expect(cards).toHaveLength(12);
      expect(cards.every((c) => c.layers.isEnabled(HIDDEN_LAYER) && c.userData.drawnInstanced)).toBe(true);
      cards[3].position.x += 1.5;
      cards[7].rotation.z += 0.4;
      const swarm = deck.stack.swarm!;
      const version = swarm.instanceMatrix.version;
      scene.updateMatrixWorld(); // what a render does first
      expect(swarm.instanceMatrix.version).toBeGreaterThan(version);
      const m = new THREE.Matrix4();
      for (let i = 0; i < cards.length; i++) {
        cards[i].updateMatrix();
        swarm.getMatrixAt(i, m);
        // The instance buffer is 32-bit floats.
        m.elements.forEach((v, j) => expect(v).toBeCloseTo(cards[i].matrix.elements[j], 5));
      }
      expect(swarm.material).toBe(cards[0].material);
      expect(swarm.geometry).toBe(cards[0].geometry);
      expect(swarm.frustumCulled).toBe(false);
      // Only one swarm per pile, however many shuffles.
      deck.stack.collapse();
      deck.stack.expand();
      expect(scene.children.filter((o) => o.name === "PILE_STACK_SWARM")).toHaveLength(1);
    });

    it("an expansion that never got its collapse (a skipped shuffle) ends by itself", () => {
      const { duel } = fakeDuel({ deckSize: 30 });
      const deck = newDeck(duel);
      deck.updateDeck();
      const now = vi.spyOn(performance, "now");
      now.mockReturnValue(1000);
      deck.stack.expand();
      expect(deck.stack.body.visible).toBe(false);
      now.mockReturnValue(1000 + 6000);
      deck.updateDeck();
      expect(deck.stack.body.visible).toBe(true);
      now.mockRestore();
    });
  });
});
