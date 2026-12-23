import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { YGODuelEvents, type Card } from "ygo-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { YGODuel } from "../../core/YGODuel";

/** Every card a list or log row gave a hold to; `hold` presses them all, as a finger would. */
const pressed = vi.hoisted(() => [] as { onTouchStart(e: unknown): void; onMouseDown(e: unknown): void }[]);
vi.mock("./pile-viewer", async (original) => {
  const actual = await original<typeof import("./pile-viewer")>();
  return {
    ...actual,
    pileCardPressHandlers: (...args: Parameters<typeof actual.pileCardPressHandlers>) => {
      const handlers = actual.pileCardPressHandlers(...args);
      pressed.push(handlers as (typeof pressed)[number]);
      return handlers;
    },
  };
});
vi.mock("../components/pile-menu", async (original) => ({ ...(await original<object>()), cardPointerEvent: () => ({}) }));

import { Banish } from "./banish";
import { DefaultLogRow } from "./duel-log/default-log";
import { StartHandLogRow } from "./duel-log/start-hand";
import { ExtraDeck } from "./extra-deck";
import { Graveyard } from "./graveyard";
import { pileCardPressHandlers } from "./pile-viewer";
import { ViewDeckPopup } from "./view-deck";

/**
 * A touch hold on a card in a list. Every card here has its id and name, as if the client held them:
 * the rule must not lean on what the server leaves out. The pile, hand or log row is player 0's.
 */
type Viewer = "player" | "opponent" | "spectator" | "open replay";
const VIEWERS: Viewer[] = ["player", "opponent", "spectator", "open replay"];
const OWNER_ONLY: Viewer[] = ["player", "open replay"];

const card = (over: object = {}) => ({
  id: 5, index: 1, name: "Set Card", desc: "", type: "Effect Monster", frameType: "effect", owner: 0, originalOwner: 0, position: "facedown", images: { small_url: "a.jpg" }, ...over,
}) as unknown as Card;

function duelFor(viewer: Viewer, zones: Record<string, Card[]> = {}) {
  const all = viewer === "open replay";
  const playerIndex = viewer === "opponent" ? 1 : viewer === "spectator" ? -1 : 0;
  const field = { banishedZone: [], graveyard: [], extraDeck: [], mainDeck: [], ...zones };
  const dispatch = vi.fn();
  const ygo = { options: {}, getField: () => ({}), state: { fields: [field, field], getCardData: (id: number) => card({ id, position: undefined, originalOwner: undefined }) } };
  const duel = {
    ygo,
    fields: [0, 1].map((p) => ({ settings: { showCards: all || p === playerIndex }, extraDeck: {} })),
    perspective: { playerIndex, isPlayer: (p: number) => p === playerIndex, isPlayerPOV: (p: number) => p === Math.max(playerIndex, 0), getPlayerCssIndex: () => 0 },
    assets: { cardImageUrl: () => "face.jpg" },
    cardBackUrl: () => "back.jpg",
    assistController: { options: null, subscribe: () => () => {} },
    actionManager: {}, gameActions: {}, config: { options: { showCards: all } },
    events: { dispatch, on: () => {}, off: () => {} },
  } as unknown as YGODuel;
  return { duel, ygo: ygo as any, dispatch };
}

/** Who gets the card from a hold on what `make` draws. */
function readers(make: (duel: YGODuel, ygo: any) => ReactElement, zones?: Record<string, Card[]>): Viewer[] {
  return VIEWERS.filter((viewer) => {
    pressed.length = 0;
    const { duel, ygo, dispatch } = duelFor(viewer, zones);
    renderToStaticMarkup(make(duel, ygo));
    for (const handlers of pressed) { handlers.onTouchStart({}); handlers.onMouseDown({}); }
    const cards = dispatch.mock.calls.filter(([name]) => name === "on-card-mouse-down").map(([, args]) => args.card);
    // Finger and mouse are answered alike.
    expect(new Set(cards.map((c) => c?.id ?? null)).size).toBeLessThanOrEqual(1);
    return cards.some(Boolean);
  });
}
const menu = { visible: true, hasAction: true };
const pile = { player: 0, isMenuVisible: false } as any;
const banished = (c: Card) => readers((duel) => <Banish duel={duel} banish={pile} {...menu} />, { banishedZone: [c] });
const extra = (c: Card) => readers((duel) => <ExtraDeck duel={duel} player={0} {...menu} />, { extraDeck: [c] });
const logRow = (log: object) => readers((duel, ygo) => <DefaultLogRow duel={duel} ygo={ygo} log={{ player: 0, id: 5, ...log } as any} />);

beforeEach(() => { pressed.length = 0; });

describe("who may read a card with a hold in a list", () => {
  it("a face-down banished card: only its own side", () => {
    expect(banished(card())).toEqual(OWNER_ONLY);
    expect(banished(card({ position: "faceup" }))).toEqual(VIEWERS);
  });

  it("the Extra Deck: only its own side, a face-up Pendulum everyone", () => {
    expect(extra(card())).toEqual(OWNER_ONLY);
    expect(extra(card({ position: "faceup" }))).toEqual(VIEWERS);
  });

  it("the Main Deck: only its own side, whatever position the card carries", () => {
    for (const position of ["facedown", "faceup"]) {
      expect(readers((duel) => <ViewDeckPopup duel={duel} deck={pile} visible />, { mainDeck: [card({ position })] })).toEqual(OWNER_ONLY);
    }
  });

  it("the Graveyard: everyone, also a card that was Set before", () => {
    expect(readers((duel) => <Graveyard duel={duel} graveyard={pile} {...menu} />, { graveyard: [card()] })).toEqual(VIEWERS);
  });

  it("the log's start hand: only its own side", () => {
    expect(readers((duel, ygo) => <StartHandLogRow duel={duel} ygo={ygo} log={{ type: "Start Hand", player: 0, cards: [{ id: 5 }] } as any} />)).toEqual(OWNER_ONLY);
  });

  it("a face-down card in the log: nobody (the row shows a card back)", () => {
    expect(logRow({ type: "Set", originZone: "H-1", zone: "S-1", position: "facedown" })).toEqual([]);
    expect(logRow({ type: "Banish FD", originZone: "H-1", zone: "B", position: "facedown" })).toEqual([]);
  });

  it("a card the log sends to a hand or face-down away: only its own side", () => {
    expect(logRow({ type: "To Hand", originZone: "S-1", zone: "H-2" })).toEqual(OWNER_ONLY);
    expect(logRow({ type: "To Extra Deck", originZone: "M-1", zone: "ED" })).toEqual(OWNER_ONLY);
    expect(logRow({ type: "Banish", originZone: "H-1", zone: "B", position: "facedown" })).toEqual(OWNER_ONLY);
  });

  it("a public card in the log: everyone", () => {
    expect(logRow({ type: "Send To GY", originZone: "S-1", zone: "GY" })).toEqual(VIEWERS);
    expect(logRow({ type: "Special Summon", originZone: "H-1", zone: "M-1", position: "faceup-attack" })).toEqual(VIEWERS);
    expect(logRow({ type: YGODuelEvents.LogType.Activate, originZone: "H-1" })).toEqual(VIEWERS);
  });

  it("the handlers themselves refuse: no caller has to ask first", () => {
    const { duel, dispatch } = duelFor("opponent");
    pileCardPressHandlers(duel, card(), "B").onMouseDown({} as any);
    expect(dispatch).toHaveBeenCalledWith("on-card-mouse-down", expect.objectContaining({ card: null }));
  });
});
