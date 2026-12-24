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

describe("GameCardHand: a card activated from the hand", () => {
  function frontOf(hand: GameCardHand) {
    return frontTextureName(hand.gameObject);
  }

  it("the bot's / a PvP opponent's hidden hand card shows its real front once revealed in place", () => {
    const duel = makeDuel();
    const card = placeholder();
    const hand = new GameCardHand({ duel, player: 1 });
    hand.setCard(card);
    hand.setIsVisible(false); // the opponent's hand: hidden front

    revealInPlace(card, 1498449, "Dracotail Faimena");
    expect(hand.syncFaces()).toBe(true);
    hand.setIsVisible(true); // what the activation does next

    expect(frontOf(hand)).toBe("Dracotail Faimena.jpg");
    expect(hand.syncFaces()).toBe(false);
  });

  it("our own hand card is drawn once and left alone", () => {
    const duel = makeDuel();
    const card = { id: 94145021, name: "Own Card", originalOwner: 0, owner: 0, images: { small_url: "Own Card.jpg" } } as unknown as Card;
    const hand = new GameCardHand({ duel, player: 0 });
    hand.setCard(card);
    const front = ((hand.gameObject as THREE.Mesh).material as THREE.Material[])[4];

    expect(hand.syncFaces()).toBe(false);
    hand.setIsVisible(true);
    expect(((hand.gameObject as THREE.Mesh).material as THREE.Material[])[4]).toBe(front);
    expect(frontOf(hand)).toBe("Own Card.jpg");
  });

  it("an unrevealed hidden hand card keeps its placeholder", () => {
    const duel = makeDuel();
    const hand = new GameCardHand({ duel, player: 1 });
    hand.setCard(placeholder());
    expect(hand.syncFaces()).toBe(false);
    expect(frontOf(hand)).toBe("hidden.jpg");
  });
});

describe("GameCard: a challenge's face-down card", () => {
  const look = (known: boolean | undefined, settings: { seeThrough: boolean; showCards: boolean }) => {
    const duel = makeDuel();
    duel.settings.getShowFaceDownCardsTransparent = () => settings.seeThrough;
    Object.assign(duel.fields[1].settings, { showCards: settings.showCards });
    const card = { ...placeholder(), id: 44095762, name: "Mirror Force", known, images: { small_url: "Mirror Force.jpg" } } as unknown as Card;
    const gameCard = new GameCard({ duel, card, stats: false });
    gameCard.updateCardStats({ zone: "S", player: 1, zoneIndex: 1 } as never);
    // The see-through face is a mesh of its own; the card back is the card itself.
    return gameCard.gameObject.visible ? "card back" : "see-through";
  };

  it("known: looks known to the solver, whatever the see-through setting", () => {
    expect(look(true, { seeThrough: false, showCards: false })).toBe("see-through");
    expect(look(true, { seeThrough: true, showCards: false })).toBe("see-through");
  });

  it("hidden: a card back, also in a replay that shows all cards", () => {
    expect(look(false, { seeThrough: true, showCards: true })).toBe("card back");
    expect(look(false, { seeThrough: true, showCards: false })).toBe("card back");
  });

  it("hidden: asks for its picture only once it is turned up", () => {
    const duel = makeDuel();
    const asked = () => vi.mocked(duel.assets.getTexture).mock.calls.map(([url]) => url);
    const card = { ...placeholder(), id: 44095762, name: "Mirror Force", known: false, images: { small_url: "Mirror Force.jpg" } } as unknown as Card;
    const gameCard = new GameCard({ duel, card, stats: false, withholdFace: true });
    expect(asked()).not.toContain("Mirror Force.jpg");
    card.position = "faceup";
    expect(gameCard.syncFaces()).toBe(true);
    expect(frontTextureName(gameCard.gameObject)).toBe("Mirror Force.jpg");
    expect(gameCard.syncFaces()).toBe(false);
  });

  it("hidden: its picture is there when it goes to the Graveyard, still face-down", () => {
    const card = { ...placeholder(), id: 44095762, name: "Mirror Force", known: false, images: { small_url: "Mirror Force.jpg" } } as unknown as Card;
    const gameCard = new GameCard({ duel: makeDuel(), card, stats: false, withholdFace: true });
    gameCard.syncFaces({ reveal: true });
    expect(frontTextureName(gameCard.gameObject)).toBe("Mirror Force.jpg");
  });

  it("no mark: as before", () => {
    expect(look(undefined, { seeThrough: true, showCards: true })).toBe("see-through");
    expect(look(undefined, { seeThrough: true, showCards: false })).toBe("card back");
  });
});
