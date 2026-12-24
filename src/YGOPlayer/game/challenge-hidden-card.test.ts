/* eslint-disable @typescript-eslint/no-explicit-any -- the duel is a hand-rolled stub */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { Card } from "ygo-core";

vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));

vi.mock("./GameCardStats", () => ({ GameCardStats: class { show() {} hide() {} render() {} destroy() {} } }));

import { YGOGameActions } from "../core/YGOGameActions";
import { cardNameFor } from "../domain/readable-card";
import { MoveCardEventHandler } from "../duel-events/events/move-card-event";
import { TargetCardEventHandler } from "../duel-events/events/target-card-event";
import { CardZone } from "./CardZone";
import { GameCardHand } from "./GameCardHand";
import { GameHand } from "./Hand";
import { getCardRotation } from "./zone-transforms";

/**
 * A challenge's hidden card on the board, with "see-through face-down cards" on (the default): its
 * picture's address is the card's id, so nobody may ask for it. Whoever takes control of the card may.
 */
const ID = 44095762;
const PICTURE = `${ID}.jpg`;
const card = (over: object = {}) => ({ id: ID, index: 7, name: "Mirror Force", type: "Trap Card", typeline: [], frameType: "trap", owner: 1, originalOwner: 1, position: "facedown", known: false, images: { small_url: PICTURE }, ...over }) as unknown as Card;

function makeDuel({ showAll = false } = {}) {
  const asked: string[] = [];
  const texture = (url: string) => { asked.push(url); return Object.assign(new THREE.Texture(), { name: url }); };
  const dispatch = vi.fn();
  const zones = new Map<string, CardZone>();
  const pileCards: GameCardHand[][] = [[], []];
  const camera = new THREE.PerspectiveCamera(45, 16 / 9);
  camera.position.set(0, 0, 30);
  const duel: any = {
    core: { scene: new THREE.Scene(), events: { on: vi.fn() }, isMobileLayout: false },
    camera,
    assets: { getTexture: texture, getCardTexture: (c: Card) => texture(c.images.small_url) },
    settings: { getShowFaceDownCardsTransparent: () => true, getConfigFromPath: () => false },
    perspective: { playerIndex: 0, isPlayerPOV: (p: number) => p === 0, isPlayer: (p: number) => p === 0 },
    gameController: { getComponent: () => undefined },
    events: { dispatch, on: vi.fn(), off: vi.fn() },
    createCdnUrl: (p: string) => p,
    updateHand: vi.fn(), renderHand: vi.fn(), renderField: vi.fn(), updateExtraDeck: vi.fn(),
    destroy: vi.fn(),
    ygo: {
      props: { options: { fieldState: [{ id: ID, zone: "S2-1", position: "facedown", known: false }] } },
      state: { getCardData: () => card({ index: undefined, position: undefined, known: undefined }) },
    },
  };
  duel.fields = [0, 1].map((p) => ({
    settings: { backCardPath: "back.jpg", showCards: showAll || p === 0, controlCards: false },
    monsterZone: [], spellTrapZone: [], extraMonsterZone: [],
    hand: { cards: pileCards[p], getCard: (i: number) => pileCards[p][i] },
  }));
  duel.gameActions = new YGOGameActions(duel);
  for (const [p, s] of [[0, ""], [1, "2"]] as const) for (const [list, z] of [["monsterZone", "M"], ["spellTrapZone", "S"]] as const)
    for (let i = 1; i <= 5; i++) {
      const zone = new CardZone({ duel, zone: `${z}${s}-${i}`, position: new THREE.Vector3(i, p, 0), rotation: new THREE.Euler() } as any);
      zones.set(zone.zone, zone);
      duel.fields[p][list].push(zone);
    }
  /** As a board render: the zone takes the card and updates it. */
  const put = (zone: string, c: Card) => { const z = zones.get(zone)!; z.setCard(c); z.updateCard(); return z; };
  const inHand = (player: number, c: Card) => {
    const el = new GameCardHand({ duel, player });
    el.setCard(c);
    pileCards[player].push(el);
    new GameHand(duel, player).render();
    return el;
  };
  const read = () => dispatch.mock.calls.filter(([name]) => name === "set-selected-card").map(([, d]) => d.card.name);
  return { duel, asked, zones, put, inHand, read };
}
const run = (Handler: any, duel: any, event: object, cardReference?: Card) => {
  const tasks: any[] = [];
  const handler = new Handler({ duel, ygo: { state: { getCardById: () => cardReference } }, event, cardReference, onCompleted: vi.fn(), playSound: vi.fn(), startTask: (t: any) => { t.start(); tasks.push(t); } });
  handler.start();
  for (let i = 0; i < 200 && tasks.some((t) => !t.isCompleted()); i++) for (const t of [...tasks]) if (!t.isCompleted()) t.update(0.05);
};
const face = (el: { gameObject: THREE.Object3D }) => ((el.gameObject as THREE.Mesh).material as THREE.MeshBasicMaterial[])[4].map?.name;

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", { matchMedia: () => ({ matches: true }), innerWidth: 1440, innerHeight: 900 }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe.each([["the usual board", false], ["\"show all cards\" on", true]])("a hidden card's picture is not asked for: %s", (_, showAll) => {
  it("in its zone, until it is turned up", () => {
    const { asked, put } = makeDuel({ showAll });
    const c = card();
    const zone = put("S2-1", c);
    expect(asked).not.toContain(PICTURE);
    (c as any).position = "faceup";
    zone.updateCard();
    expect(asked).toContain(PICTURE);
  });

  it("on its way to the hand, and in the hand, where it is a card back", () => {
    const { duel, asked, put, inHand } = makeDuel({ showAll });
    const c = card();
    put("S2-1", c);
    const el = inHand(1, c);
    run(MoveCardEventHandler, duel, { type: "To Hand", player: 1, id: ID, originZone: "S2-1", zone: "H2-1" }, c);
    expect(face(el)).toBe("back.jpg");
    expect(asked).not.toContain(PICTURE);
    expect(Math.abs(getCardRotation(duel, c, "H2-1").y)).toBeCloseTo(Math.PI);
  });

  it("set again from the hand", () => {
    const { duel, asked, zones } = makeDuel({ showAll });
    duel.fields[1].hand.removeCardFromCardReference = vi.fn();
    duel.fields[1].hand.cards.push({ gameObject: new THREE.Object3D(), position: new THREE.Vector3() });
    const c = card();
    run(MoveCardEventHandler, duel, { type: "Set", player: 1, id: ID, originZone: "H2-1", zone: "S2-2" }, c);
    expect(zones.get("S2-2")!.getCardReference()).toBe(c);
    expect(asked).not.toContain(PICTURE);
    // The same card object on the board: activated there, it shows itself.
    (c as any).position = "faceup";
    zones.get("S2-2")!.updateCard();
    expect(face(zones.get("S2-2")!.getGameCard())).toBe(PICTURE);
  });

  it("targeted in the hand", () => {
    const { duel, asked, inHand } = makeDuel({ showAll });
    inHand(1, card({ position: undefined }));
    run(TargetCardEventHandler, duel, { type: "Target", player: 0, id: ID, originZone: "H2-1" });
    expect(asked).not.toContain(PICTURE);
  });
});

describe("the opponent's hand in a challenge that hides cards", () => {
  it("asks for no picture the player may not see; it comes when the cards are shown", () => {
    const { duel, asked, inHand } = makeDuel();
    const el = inHand(1, card({ known: undefined, position: undefined, images: { small_url: "hand.jpg" } }));
    expect(asked).not.toContain("hand.jpg");
    duel.fields[1].settings.showCards = true;
    new GameHand(duel, 1).render();
    expect(face(el)).toBe("hand.jpg");
  });
});

describe("a hidden monster the solver takes over", () => {
  const hover = (zone: CardZone) => { zone.onMouseEnter({} as any); vi.advanceTimersByTime(500); };
  it("is read by the solver while they control it, and no more once it goes back", () => {
    const { duel, put, zones, read, asked } = makeDuel();
    const c = card({ type: "Effect Monster", frameType: "effect" });
    hover(put("M2-3", c));
    expect(read()).toEqual([]);

    zones.get("M2-3")!.destroyCard();
    hover(put("M-3", c));
    expect(read()).toEqual(["Mirror Force"]);
    expect(cardNameFor(duel, c, "M-3")).toBe("Mirror Force");
    expect(asked).toContain(PICTURE);

    zones.get("M-3")!.destroyCard();
    const back = put("M2-3", c);
    hover(back);
    expect(read()).toHaveLength(1);
    expect(cardNameFor(duel, c, "M2-3")).toBeUndefined();
    expect(back.getGameCard().gameObject.visible).toBe(true); // the card back, not see-through
  });

  it("is still nobody's to read in the opponent's Deck, hand or zones", () => {
    const { duel } = makeDuel({ showAll: true });
    for (const zone of ["M2-1", "H2-1", "D2-1", "B2-1", "ED2"]) expect(cardNameFor(duel, card(), zone)).toBeUndefined();
  });
});
