/* eslint-disable @typescript-eslint/no-explicit-any -- partial duels and prompts */
/** The files the lists and dialogs of a duel show their small tiles from, with the real YGOAssets. */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOAssets } from "../../core/YGOAssets";
import { EventBus } from "../../scripts/event-bus";
import { CardStatsDialog } from "../actions/card-stats-dialog";
import { LOC_HAND, LOC_MZONE } from "../assist-prompt";
import { findAll, installMiniDom, propsOf } from "../components/player-hud/mini-dom.test-helper";
import { PromptView } from "./assist-prompt-view";
import { DeckSearchPopup } from "./deck-search/DeckSearchPopup";
import { ExtraDeck } from "./extra-deck";
import { PileChoicePopup } from "./pile-choice/PileChoicePopup";
import { ChainPromptDialog } from "./prompt-dialog/ChainPromptDialog";
import { SelectCardPopup } from "./select-card";
import { SelectedCardHighlightedMenu } from "./select-card-highligh-menu";
import { ViewDeckPopup } from "./view-deck";

const FULL = "https://cdn/images/cards/", SMALL = "https://cdn/images/cards_small/", BACK = "https://cdn/images/card_back.webp";
const card = (id: number) => ({ id, index: id, name: `Card ${id}`, type: "Effect Monster", frameType: "effect", typeline: [], owner: 0, images: { small_url: `${FULL}${id}.jpg` } }) as any;
let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let duel: any;

beforeEach(() => {
  dom = installMiniDom();
  root = createRoot(dom.container as never);
  const none = () => () => undefined;
  const field = { mainDeck: [card(1)], extraDeck: [card(1)], monsterZone: [card(1)], extraMonsterZone: [], hand: [card(2)], graveyard: [], banishedZone: [] };
  duel = {
    core: { textureLoader: { load: () => ({}) } },
    events: new EventBus(), config: { options: {} }, perspective: { playerIndex: 0 },
    cardBackUrl: () => BACK, createCdnUrl: (p: string) => `https://cdn${p}`,
    ygo: { options: {}, getField: () => field, state: { fields: [field, field], getCardData: card, registerCardData() {} } },
    fields: [{ settings: { showCards: true }, extraDeck: {} }],
    serverActions: { room: { send: () => true } }, gameActions: { setPlayerState() {}, setSelectedCard() {} },
    assistController: { options: null, subscribe: none, setHandPick: none, setPromptDoublePick: none, dropIntent: null, clearDropIntent() {} },
    globalHotKeysManager: { on: none }, actionManager: { clearAction() {} },
  };
  duel.assets = new YGOAssets(duel);
  duel.assets.smallListImages = true;
});
afterEach(() => { act(() => root.unmount()); dom.restore(); });

const images = () => findAll(dom.container as never, (el) => el.tagName.toLowerCase() === "img");
const show = (view: ReactElement) => { act(() => root.render(view)); return images().map((el) => propsOf(el).src); };
const act1 = vi.fn();
const prompt = (codes: number[], more = {}) => ({ player: 0, msg: 15, kind: "card", min: 1, max: 1, candidates: codes.map((code, seq) => ({ code, ctrl: 0, loc: LOC_MZONE, seq, pos: 1 })), ...more }) as any;
const promptView = (p: any) => <PromptView duel={duel} prompt={p} busy={false} pendingKey={null} respond={act1} onHover={act1} inDialog />;

describe("small tiles use the small files", () => {
  it("the choice from a pile; a hidden card stays a back", () => {
    const p = prompt([1, 0]);
    p.candidates.forEach((c: any) => { c.loc = LOC_HAND; });
    expect(show(<PileChoicePopup duel={duel} container={dom.container as never} prompt={p} selected={[]} busy={false} pendingKey={null}
      onToggle={act1} onPick={act1} onConfirm={act1} onClose={act1} />)).toEqual([`${SMALL}1.jpg`, BACK]);
  });

  it("the deck search window", () => {
    act(() => root.render(<DeckSearchPopup duel={duel} visible />));
    act(() => duel.events.dispatch("deck-search-contents", { success: true, size: 1, cards: [{ id: 1, count: 1 }] }));
    expect(images().map((el) => propsOf(el).src)).toEqual([`${SMALL}1.jpg`]);
  });

  it("the deck and Extra Deck views", () => {
    expect(show(<ViewDeckPopup duel={duel} deck={{ player: 0 } as never} visible />)).toEqual([`${SMALL}1.jpg`]);
    expect(show(<ExtraDeck duel={duel} player={0} visible hasAction={false} />)).toEqual([`${SMALL}1.jpg`]);
  });

  it("the choice from the field and hand, and the stats dialog", () => {
    expect(show(<SelectCardPopup player={0} visible filter={{ monsters: true, field: true, hand: true, mainDeck: false }} onSelectCards={act1} duel={duel} />))
      .toEqual([`${SMALL}1.jpg`, `${SMALL}2.jpg`]);
    expect(show(<CardStatsDialog duel={duel} card={card(1)} player={0} originZone={"M-1" as never} clearAction={act1} />)).toEqual([`${SMALL}1.jpg`]);
  });

  it("the prompts: cards to choose, the card a question is about, the chain window", () => {
    expect(show(promptView(prompt([1, 2])))).toEqual([`${SMALL}1.jpg`, `${SMALL}2.jpg`]);
    expect(show(promptView(prompt([], { kind: "yesNo", code: 1 })))).toEqual([`${SMALL}1.jpg`]);
    const row = { key: "a", label: "Card 1", commandType: "Activate", data: { id: 1, ctrl: 0, loc: 2, seq: 0 }, code: 1, count: 1, highlight: true, tone: "quick" } as any;
    expect(show(<ChainPromptDialog duel={duel} title="Respond" rows={[row]} chainLength={1} respondingTo="X" busy={false} pendingKey={null} choose={act1} onHover={act1} />)).toEqual([`${SMALL}1.jpg`]);
  });

  it("but the full file of a card the board has loaded", () => {
    duel.assets.getTexture(`${FULL}1.jpg`);
    expect(show(promptView(prompt([1, 2])))).toEqual([`${FULL}1.jpg`, `${SMALL}2.jpg`]);
  });
});

it("the enlarged card has the small file behind the full one, in a new element for each card", () => {
  const enlarged = (id: number) => <SelectedCardHighlightedMenu duel={duel} visible
    card={{ ...card(id), desc: "Text", atk: 1, def: 1, level: 4, attribute: "DARK", race: "Warrior" }} />;
  expect(show(enlarged(1))).toEqual([`${FULL}1.jpg`]);
  expect(propsOf(images()[0]).style.backgroundImage).toBe(`url("${SMALL}1.jpg")`);
  const first = images()[0];
  expect(show(enlarged(2))).toEqual([`${FULL}2.jpg`]);
  expect(propsOf(images()[0]).style.backgroundImage).toBe(`url("${SMALL}2.jpg")`);
  expect(images()[0] === first).toBe(false);
});

describe("the next question never shows the last card's picture while its own loads", () => {
  it("in the only card to choose", () => {
    show(promptView(prompt([1])));
    const first = images()[0];
    expect(show(promptView(prompt([2])))).toEqual([`${SMALL}2.jpg`]);
    expect(images()[0] === first).toBe(false);
  });

  it("in the card a question is about", () => {
    show(promptView(prompt([], { kind: "yesNo", code: 1 })));
    const first = images()[0];
    show(promptView(prompt([], { kind: "yesNo", code: 2 })));
    expect(images()[0] === first).toBe(false);
  });
});

/** Each picture on screen after its file failed `times` times. */
const failed = (times: number) => images().map((el) => {
  const img: any = { dataset: {}, src: propsOf(el).src, getAttribute: () => img.src };
  for (let i = 0; i < times; i++) propsOf(el).onError({ currentTarget: img });
  return decodeURIComponent(img.src);
});

it.each<[string, () => ReactElement]>([
  ["the choice from a pile", () => <PileChoicePopup duel={duel} container={dom.container as never} prompt={prompt([1])} selected={[]} busy={false} pendingKey={null}
    onToggle={act1} onPick={act1} onConfirm={act1} onClose={act1} />],
  ["the deck view", () => <ViewDeckPopup duel={duel} deck={{ player: 0 } as never} visible />],
  ["the Extra Deck view", () => <ExtraDeck duel={duel} player={0} visible hasAction={false} />],
  ["the choice from the field", () => <SelectCardPopup player={0} visible filter={{ monsters: true, field: true, hand: false, mainDeck: false }} onSelectCards={act1} duel={duel} />],
  ["the stats dialog", () => <CardStatsDialog duel={duel} card={card(1)} player={0} originZone={"M-1" as never} clearAction={act1} />],
  ["a prompt's cards", () => promptView(prompt([1]))],
  ["the card a question is about", () => promptView(prompt([], { kind: "yesNo", code: 1 }))],
])("%s: a small file that is missing gives way to the full one, and that to the card's name", (_, view) => {
  const small = show(view());
  expect(small[0]).toBe(`${SMALL}1.jpg`);
  expect(failed(1)).toEqual(small.map((url) => url.replace(SMALL, FULL)));
  expect(failed(2)[0]).toContain("Card 1");
});

it("the deck search window and the chain window too", () => {
  act(() => root.render(<DeckSearchPopup duel={duel} visible />));
  act(() => duel.events.dispatch("deck-search-contents", { success: true, size: 1, cards: [{ id: 1, count: 1 }] }));
  expect(failed(1)).toEqual([`${FULL}1.jpg`]);
  const row = { key: "a", label: "Card 1", commandType: "Activate", data: { id: 1, ctrl: 0, loc: 2, seq: 0 }, code: 1, count: 1, highlight: true, tone: "quick" } as any;
  show(<ChainPromptDialog duel={duel} title="Respond" rows={[row]} chainLength={1} respondingTo="X" busy={false} pendingKey={null} choose={act1} onHover={act1} />);
  expect(failed(1)).toEqual([`${FULL}1.jpg`]);
});
