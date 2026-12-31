import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Card } from "ygo-core";
import { YGOAssets } from "../../../../core/YGOAssets";
import type { YGODuel } from "../../../../core/YGODuel";
import { EventBus } from "../../../../scripts/event-bus";
import { findAll, installMiniDom, propsOf } from "../../../components/player-hud/mini-dom.test-helper";
import { parseSelectedCard, SelectedCardMenu } from "./selected-card-menu";

const card = (fields: Partial<Card> & { humanReadableCardType?: string }) =>
  ({ id: 1, name: "Card", type: "", frameType: "", typeline: [], desc: "", ...fields }) as Card;

describe("parseSelectedCard", () => {
  it("is null without a card", () => {
    expect(parseSelectedCard(null)).toBeNull();
  });

  it("gives a Spell its kind's icon from the card data's type label", () => {
    const quickPlay = parseSelectedCard(card({ frameType: "spell", type: "Spell Card", humanReadableCardType: "Quick-Play Spell" }))!;
    expect(quickPlay.cardTypeName).toBe("Quick-Play Spell");
    expect(quickPlay.cardTypeIcon).toBe("ygo-card-stats-icon-quick");
    expect(quickPlay.colorClassName).toBe("ygo-spell-card-bg");
    expect(quickPlay.type).toBe("[Spell]");
  });

  it("calls a Spell / Trap without a known label Normal", () => {
    expect(parseSelectedCard(card({ frameType: "spell", type: "Spell Card" }))!.cardTypeName).toBe("Normal Spell");
    const trap = parseSelectedCard(card({ frameType: "trap", type: "Trap Card", humanReadableCardType: "Something else" }))!;
    expect(trap.cardTypeName).toBe("Normal Trap");
    expect(trap.cardTypeIcon).toBe("");
  });

  it("gives a Counter Trap its icon", () => {
    const trap = parseSelectedCard(card({ frameType: "trap", type: "Trap Card", humanReadableCardType: "Counter Trap" }))!;
    expect(trap.cardTypeIcon).toBe("ygo-card-stats-icon-counter");
    expect(trap.colorClassName).toBe("ygo-trap-card-bg");
  });

  it("shows a monster's typeline and splits its text into lines", () => {
    const monster = parseSelectedCard(card({ frameType: "effect", type: "Effect Monster", typeline: ["Zombie", "Tuner", "Effect"], desc: "line 1\nline 2" }))!;
    expect(monster.type).toBe("[Zombie/Tuner/Effect]");
    expect(monster.colorClassName).toBe("ygo-effect-monster-card-bg");
    expect(monster.cardDescription).toHaveLength(2);
  });
});

describe("the card's picture", () => {
  const FULL = "https://cdn/images/cards/", SMALL = "https://cdn/images/cards_small/", BACK = "https://cdn/images/card_back.png";
  const pictured = (id: number, url = `${FULL}${id}.jpg`) => card({ id, name: `Card ${id}`, frameType: "effect", type: "Effect Monster", images: { small_url: url } as Card["images"] });
  let dom: ReturnType<typeof installMiniDom>;
  let root: Root;
  let duel: YGODuel;

  beforeEach(() => {
    dom = installMiniDom();
    root = createRoot(dom.container as never);
    duel = { events: new EventBus(), core: { textureLoader: { load: () => ({}) } } } as unknown as YGODuel;
    duel.assets = new YGOAssets(duel);
    duel.assets.smallListImages = true;
    act(() => root.render(<SelectedCardMenu duel={duel} />));
  });
  afterEach(() => { act(() => root.unmount()); dom.restore(); });

  const select = (c: Card) => act(() => duel.events.dispatch("set-selected-card", { card: c }));
  const element = () => findAll(dom.container as never, (el) => el.tagName.toLowerCase() === "img" && String(propsOf(el).alt).startsWith("Card "))[0];
  const src = () => propsOf(element()).src;

  it("is the small file, in a new element for each card: never the last card's picture", () => {
    select(pictured(1));
    expect(src()).toBe(`${SMALL}1.jpg`);
    const first = element();
    select(pictured(2));
    expect(src()).toBe(`${SMALL}2.jpg`);
    expect(element() === first).toBe(false);
  });

  it("is the full file when the board has loaded that, or the small one is not sharp enough", () => {
    duel.assets.getTexture(`${FULL}1.jpg`);
    select(pictured(1));
    expect(src()).toBe(`${FULL}1.jpg`);
    duel.assets.smallListImages = false;
    select(pictured(2));
    expect(src()).toBe(`${FULL}2.jpg`);
  });

  it("goes to the full file when there is no small one, then to the card's tile", () => {
    select(pictured(1));
    const img = { dataset: {}, src: String(src()), getAttribute: () => img.src } as unknown as HTMLImageElement;
    propsOf(element()).onError({ currentTarget: img });
    expect(img.src).toBe(`${FULL}1.jpg`);
    propsOf(element()).onError({ currentTarget: img });
    expect(decodeURIComponent(img.src)).toContain("Card 1");
  });

  it("stays the card back for a card nobody has seen", () => {
    select(pictured(0, BACK));
    expect(src()).toBe(BACK);
  });
});
