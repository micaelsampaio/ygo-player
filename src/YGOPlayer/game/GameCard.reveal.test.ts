import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { Card } from "ygo-core";

vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));

import { GameCard } from "./GameCard";
import { GameCardHand } from "./GameCardHand";
import type { YGODuel } from "../core/YGODuel";

/**
 * Hidden information (bot duels, PvP): the opponent's face-down card is a
 * placeholder (id 0) on this client until the server reveals it, and ygo-core
 * reveals it IN PLACE (YGOGameState.revealHiddenCard: same Card object, new
 * id and data). A bot's Set Spell/Trap activated, or a flipped monster, must
 * then turn face-up showing the real card, not the placeholder's face.
 */
function placeholder(): Card {
  return { id: 0, name: "Unknown Card", originalOwner: 1, owner: 1, position: "facedown", images: { small_url: "hidden.jpg" } } as unknown as Card;
}

/** What revealHiddenCard does: the same object becomes the real card, game state kept. */
function revealInPlace(card: Card, id: number, name: string) {
  Object.assign(card, { id, name, images: { small_url: `${name}.jpg` }, position: "faceup" });
}

function makeDuel() {
  const textures = new Map<string, THREE.Texture>();
  const getTexture = vi.fn((url: string) => {
    if (!textures.has(url)) textures.set(url, Object.assign(new THREE.Texture(), { name: url }));
    return textures.get(url)!;
  });
  const duel = {
    core: { scene: new THREE.Scene() },
    assets: { getTexture, getCardTexture: (card: { images: { small_url: string } }) => getTexture(card.images.small_url) },
    fields: [{ settings: { backCardPath: "back.jpg" } }, { settings: { backCardPath: "back.jpg" } }],
    settings: { getShowFaceDownCardsTransparent: () => false },
    gameController: { getComponent: () => undefined },
    destroy: vi.fn(),
  };
  return duel as unknown as YGODuel;
}

function frontTextureName(mesh: THREE.Object3D): string | undefined {
  const materials = (mesh as THREE.Mesh).material as THREE.MeshBasicMaterial[];
  return materials[4].map?.name;
}

describe("GameCard: a hidden card revealed in place", () => {
  it("redraws its faces with the real card (a bot's Set Spell/Trap activated)", () => {
    const duel = makeDuel();
    const card = placeholder();
    const gameCard = new GameCard({ duel, card, stats: false });
    expect(frontTextureName(gameCard.gameObject)).toBe("hidden.jpg");

    revealInPlace(card, 69932023, "Dracotail Horn");

    expect(gameCard.syncFaces()).toBe(true);
    expect(frontTextureName(gameCard.gameObject)).toBe("Dracotail Horn.jpg");
    // Nothing more to redraw until the card changes again.
    expect(gameCard.syncFaces()).toBe(false);
  });

  it("keeps the placeholder for a face-down card that was not revealed", () => {
    const duel = makeDuel();
    const card = placeholder();
    const gameCard = new GameCard({ duel, card, stats: false });

    expect(gameCard.syncFaces()).toBe(false);
    expect(frontTextureName(gameCard.gameObject)).toBe("hidden.jpg");
    expect(card.id).toBe(0);
  });
});

describe("GameCardHand: a hidden hand card revealed in place", () => {
  it("redraws its faces when setCard gets the same object with a new id", () => {
    const duel = makeDuel();
    const card = placeholder();
    const hand = new GameCardHand({ duel, player: 1 });
    hand.setCard(card);
    expect(frontTextureName(hand.gameObject)).toBe("hidden.jpg");

    revealInPlace(card, 6153210, "Ketu Dracotail");
    hand.setCard(card);

    expect(frontTextureName(hand.gameObject)).toBe("Ketu Dracotail.jpg");
  });
});
