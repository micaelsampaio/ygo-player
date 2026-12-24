/* eslint-disable @typescript-eslint/no-explicit-any -- the duel is a hand-rolled stub */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType, type Card } from "ygo-core";

vi.mock("../scripts/ygo-utils", async (original) => ({
  ...(await original<object>()),
  getCardZones: () => [{ zone: "M2-5" }],
  getXyzMonstersZones: () => [{ zone: "M2-4", getCardReference: () => ({ index: 99 }) }],
}));

import { YGOGameActions } from "../core/YGOGameActions";
import { cardNameFor, hiddenPromptCard } from "../domain/readable-card";
import { promptAsSeen, type PromptData } from "../domain/assist-prompt";
import { DefaultLogRow } from "./menus/duel-log/default-log";
import { TooltipCommandWithCardName } from "./menus/timeline/tooltips/command-with-card-name";

/**
 * A challenge's hidden card (Card.known === false) is never named or pictured before it is turned
 * up, also where one person sees and controls both sides (showCards for both: the strictest case).
 */
const ID = 44095762;
const NAME = "Mirror Force";
const data = { id: ID, name: NAME, desc: "Destroy them.", images: { small_url: `https://cdn/${ID}.jpg` }, typeline: [], frameType: "trap" };
const setCard = (over: object = {}) => ({ ...data, index: 7, owner: 1, originalOwner: 1, position: "facedown", known: false, ...over }) as unknown as Card;

/** `known`: the author's mark; null: a challenge from before the marks (nothing in the data). */
function makeDuel(known: boolean | null = false) {
  const dispatch = vi.fn();
  const selections: any[] = [];
  const duel: any = {
    fields: [0, 1].map(() => ({ settings: { showCards: true, controlCards: true, backCardPath: "back" } })),
    config: { options: { showCards: true } },
    perspective: { playerIndex: 0, isPlayerPOV: (p: number) => p === 0, getPlayerCssIndex: (p: number) => p + 1, subscribe: () => () => {}, getSnapshot: () => 0 },
    events: { dispatch, on: vi.fn(), off: vi.fn() },
    assets: { cardImageUrl: (c: Card) => c.images.small_url },
    cardBackUrl: () => "back.png",
    client: { type: YGOClientType.PLAYER },
    serverActions: { getActivePlayer: () => 1 },
    gameController: { getComponent: () => ({ startSelection: (s: any) => selections.push(s), startMultipleSelection: (s: any) => selections.push(s) }) },
    execCommand: vi.fn(),
    ygo: {
      options: { viewOpponentCards: true },
      props: { options: { fieldState: [{ id: ID, zone: "S2-1", position: "facedown", ...(known === null ? {} : { known }) }] } },
      state: { fields: [{ extraDeck: [] }, { extraDeck: [] }], getCardData: (id: number) => (id === ID ? data : { ...data, id, name: `Card ${id}`, images: { small_url: `https://cdn/${id}.jpg` } }) },
    },
  };
  return { duel, dispatch, selections, actions: new YGOGameActions(duel) };
}
const secret = new RegExp(`${NAME}|${ID}`);

describe("the card window", () => {
  const shown = (over: object, args: object = {}, known: boolean | null = false) => {
    const { actions, dispatch } = makeDuel(known);
    actions.setSelectedCard({ card: setCard(over), player: 1, zone: "S2-1", ...args });
    return dispatch.mock.calls.length > 0;
  };
  it("does not open a hidden card on the field, in the hand or in the Deck", () => {
    expect(shown({})).toBe(false);
    expect(shown({}, { zone: undefined, player: undefined })).toBe(false);
    expect(shown({}, { zone: "H2-1" })).toBe(false);
    expect(shown({ position: "faceup" }, { zone: "H2-1" })).toBe(false);
    expect(shown({}, { zone: "D2-1" })).toBe(false);
  });
  it("opens it once it was turned up or lies in the Graveyard", () => {
    expect(shown({ position: "faceup" })).toBe(true);
    expect(shown({}, { zone: "GY2-1" })).toBe(true);
    expect(shown({}, { force: true })).toBe(true);
  });
  it("opens a known card, and one without a mark as before", () => {
    expect(shown({ known: true }, {}, true)).toBe(true);
    expect(shown({ known: undefined }, {}, null)).toBe(true);
  });
});

describe("the titles over the board", () => {
  const CASES: [string, (a: YGOGameActions, card: Card) => void][] = [
    ["move", (a, card) => a.moveCard({ card, originZone: "S2-1" })],
    ["to a Spell & Trap Zone", (a, card) => a.toST({ card, originZone: "S2-1" })],
    ["activate", (a, card) => a.activateCard({ card, originZone: "S2-1", selectZone: true } as any)],
    ["set", (a, card) => a.setCard({ card, originZone: "H2-1", selectZone: true } as any)],
    ["attach", (a, card) => a.attachMaterial({ card, originZone: "S2-1" } as any)],
    ["Special Summon", (a, card) => a.specialSummon({ card, originZone: "M2-1", selectZone: true } as any)],
  ];
  const titleOf = (run: (typeof CASES)[number][1], known: boolean | null) => {
    const { actions, selections } = makeDuel(known);
    run(actions, setCard({ known: known ?? undefined }));
    expect(selections).toHaveLength(1);
    return selections[0].title ?? selections[0].titleFor?.(0);
  };
  it.each(CASES)("%s: not the name of a hidden card", (_, run) => {
    expect(titleOf(run, false)).toContain("this card");
    expect(titleOf(run, false)).not.toMatch(secret);
    expect(titleOf(run, null)).toContain(NAME);
  });
});

describe("the duel log and the timeline", () => {
  const row = (log: object, known: boolean | null = false) => {
    const { duel } = makeDuel(known);
    return renderToStaticMarkup(<DefaultLogRow duel={duel} ygo={duel.ygo} log={{ player: 1, commandId: 1, id: ID, ...log } as never} />);
  };
  it.each([
    ["moved, still face-down", { type: "Move Card", originZone: "S2-1", zone: "S2-2", position: "facedown" }],
    ["returned to the hand", { type: "To Hand", originZone: "S2-1", zone: "H2" }],
    ["returned to the Deck", { type: "To Deck", originZone: "S2-1", zone: "D2" }],
    ["banished face-down", { type: "Banish", originZone: "S2-1", zone: "B2", position: "facedown" }],
    ["targeted by an effect", { type: "Activate", player: 0, id: 1, zone: "S-1", position: "faceup", targets: [{ id: ID, zone: "S2-1", position: "facedown" }] }],
  ])("%s: no name, no picture", (_, log) => {
    expect(row(log)).not.toMatch(secret);
  });
  it("says a Set card was the target", () => {
    expect(row({ type: "Activate", player: 0, id: 1, zone: "S-1", position: "faceup", targets: [{ id: ID, zone: "S2-1", position: "facedown" }] })).toContain("targets a Set card");
  });
  it.each([
    ["activated", { type: "Activate", zone: "S2-1", position: "faceup" }],
    ["sent to the Graveyard", { type: "Send To GY", originZone: "S2-1", zone: "GY2" }],
    ["turned up", { type: "Flip", zone: "S2-1", position: "faceup" }],
  ])("%s: everybody reads it", (_, log) => {
    expect(row(log)).toContain(NAME);
  });
  it("without a mark the row of a card that went to the hand names it, as before", () => {
    expect(row({ type: "To Hand", originZone: "S2-1", zone: "H2" }, null)).toContain(NAME);
  });
  it("the timeline does not name it", () => {
    const tip = (known: boolean | null, command: object) => renderToStaticMarkup(<TooltipCommandWithCardName duel={makeDuel(known).duel} command={{ type: "To Hand", data: { player: 1, ...command } } as never} {...({} as any)} />);
    expect(tip(false, { id: ID, originZone: "S2-1" })).not.toMatch(secret);
    expect(tip(false, { ids: [{ id: ID }], originZone: "S2-1" })).not.toMatch(secret);
    expect(tip(null, { id: ID, originZone: "S2-1" })).toContain(NAME);
  });
});

describe("the engine's questions", () => {
  const ref = (over: object) => ({ code: ID, ctrl: 1, loc: 0x08, seq: 0, pos: 0xa, ...over });
  const seen = (r: object) => promptAsSeen({ kind: "selectCard", player: 0, candidates: [r] } as unknown as PromptData, true, hiddenPromptCard(makeDuel().duel)).candidates![0].code;
  it("a hidden candidate has no code, also where the opponent's cards show", () => {
    expect(seen(ref({}))).toBe(0);
    expect(seen(ref({ loc: 0x02 }))).toBe(0);
  });
  it("a face-up one, one in the Graveyard and the solver's own copy keep it", () => {
    expect(seen(ref({ pos: 0x5 }))).toBe(ID);
    expect(seen(ref({ loc: 0x10 }))).toBe(ID);
    expect(seen(ref({ ctrl: 0 }))).toBe(ID);
  });
});

describe("cardNameFor", () => {
  it("knows a hidden card also by its data only (a log row, a prompt, a command)", () => {
    const { duel } = makeDuel();
    expect(cardNameFor(duel, data as unknown as Card, "S2-3")).toBeUndefined();
    expect(cardNameFor(duel, data as unknown as Card, "S-3")).toBe(NAME);
    expect(cardNameFor(duel, data as unknown as Card, "GY2-1")).toBe(NAME);
  });
});
