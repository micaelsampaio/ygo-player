import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { Card } from "ygo-core";

vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));

import { GameCardHand } from "./GameCardHand";
import type { YGODuel } from "../core/YGODuel";

function makeDuel() {
  const textures = new Map<string, THREE.Texture>();
  const getTexture = (url: string) => {
    if (!textures.has(url)) textures.set(url, Object.assign(new THREE.Texture(), { name: url }));
    return textures.get(url)!;
  };
  return {
    core: { scene: new THREE.Scene() },
    assets: { getTexture, getCardTexture: (card: { images: { small_url: string } }) => getTexture(card.images.small_url) },
    fields: [{ settings: { backCardPath: "back0.jpg" } }, { settings: { backCardPath: "back1.jpg" } }],
    gameController: { getComponent: () => undefined },
    destroy: vi.fn(),
  } as unknown as YGODuel;
}
const card = (id: number, name: string, owner: number) => ({ id, name, originalOwner: owner, owner, images: { small_url: `${name}.jpg` } }) as unknown as Card;
/** The picture on the side turned to the viewer. */
const face = (c: GameCardHand) => ((c.gameObject as THREE.Mesh).material as THREE.MeshBasicMaterial[])[4].map?.name;

describe("GameCardHand: a hand this viewer may not see (a spectator's lower hand)", () => {
  it("shows card backs, not black boxes", () => {
    const hand = new GameCardHand({ duel: makeDuel(), player: 0 });
    hand.setCard(card(0, "Unknown Card", 0));
    hand.setIsVisible(false);
    expect(face(hand)).toBe("back0.jpg");
  });

  it("never the card's own picture, even when the client knows the card; it comes back when it may be seen", () => {
    const hand = new GameCardHand({ duel: makeDuel(), player: 1 });
    hand.setCard(card(46986414, "Dark Magician", 1));
    expect(face(hand)).toBe("Dark Magician.jpg");
    hand.setIsVisible(false);
    expect(face(hand)).toBe("back1.jpg");
    hand.setIsVisible(true);
    expect(face(hand)).toBe("Dark Magician.jpg");
  });
});
