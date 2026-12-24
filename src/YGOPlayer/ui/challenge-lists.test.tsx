/* eslint-disable @typescript-eslint/no-explicit-any -- the duel is a hand-rolled stub */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import type { Card } from "ygo-core";
import { CardStatsDialog } from "./actions/card-stats-dialog";
import { LOC_SZONE } from "./assist-prompt";
import { PromptView } from "./menus/assist-prompt-view";
import { Banish } from "./menus/banish";
import { StartHandLogRow } from "./menus/duel-log/start-hand";
import { ExtraDeck } from "./menus/extra-deck";
import { SelectCardPopup } from "./menus/select-card";
import { ViewDeckPopup } from "./menus/view-deck";

/** Lists and dialogs with a challenge's hidden card, where one person sees both sides (the strictest case). */
const ID = 44095762;
const card = (known: boolean | undefined, over: object = {}) => ({
  id: ID, index: 7, name: "Mirror Force", desc: "", type: "Effect Monster", frameType: "effect", typeline: [], owner: 1, originalOwner: 1, position: "facedown", known, images: { small_url: `/${ID}.jpg` }, ...over,
}) as unknown as Card;

function duelWith(known: boolean | undefined, zones: Record<string, (Card | null)[]> = {}): any {
  const field = { banishedZone: [], graveyard: [], extraDeck: [], mainDeck: [], hand: [], monsterZone: [], extraMonsterZone: [], ...zones };
  return {
    ygo: {
      options: { viewOpponentCards: true }, getField: () => ({}),
      props: { options: { fieldState: [{ id: ID, zone: "M2-1", position: "facedown", known }] } },
      state: { fields: [field, field], getCardData: (id: number) => card(undefined, { id, index: undefined }) },
    },
    fields: [0, 1].map(() => ({ settings: { showCards: true, controlCards: true }, extraDeck: {} })),
    perspective: { playerIndex: 0, isPlayer: () => true, isPlayerPOV: () => true, getPlayerCssIndex: () => 0 },
    assets: { cardImageUrl: (c: Card) => c.images.small_url },
    cardBackUrl: () => "/back.jpg", createCdnUrl: (p: string) => p,
    assistController: { options: null, subscribe: () => () => {}, setHandPick: () => () => {}, setPromptDoublePick: () => () => {}, dropIntent: null, clearDropIntent: vi.fn() },
    globalHotKeysManager: { on: () => () => {} },
    actionManager: { clearAction: vi.fn() }, gameActions: {}, config: { options: { showCards: true } },
    events: { dispatch: vi.fn(), on: () => () => {}, off: () => {} },
  };
}
const menu = { visible: true, hasAction: true };
const LISTS: [string, (known: boolean | undefined) => ReactElement][] = [
  ["the banished cards", (known) => <Banish duel={duelWith(known, { banishedZone: [card(known)] })} banish={{ player: 1, isMenuVisible: false } as any} {...menu} />],
  ["the Extra Deck", (known) => <ExtraDeck duel={duelWith(known, { extraDeck: [card(known)] })} player={1} {...menu} />],
  ["choosing cards", (known) => <SelectCardPopup player={1} visible filter={{ monsters: true, field: true, hand: true, mainDeck: false } as any} onSelectCards={() => {}} duel={duelWith(known, { monsterZone: [card(known)] })} />],
  ["the Deck", (known) => <ViewDeckPopup duel={duelWith(known, { mainDeck: [card(known, { position: undefined })] })} deck={{ player: 1 } as any} visible />],
  ["the hand in the duel log", (known) => { const duel = duelWith(known); return <StartHandLogRow duel={duel} ygo={duel.ygo} log={{ type: "Swap Hand", player: 1, cards: [{ id: ID }] } as any} />; }],
  ["the ATK / DEF dialog", (known) => <CardStatsDialog duel={duelWith(known)} card={card(known)} player={1} originZone="M2-1" clearAction={() => {}} />],
  ["the engine's question", (known) => <PromptView duel={duelWith(known)} prompt={{ player: 0, msg: 15, kind: "card", min: 1, max: 1, candidates: [{ code: ID, ctrl: 1, loc: LOC_SZONE, seq: 0, pos: 0x8 }] } as any} busy={false} pendingKey={null} respond={vi.fn()} onHover={vi.fn()} inDialog />],
];

describe.each(LISTS)("%s", (_, make) => {
  it("shows a hidden card as a card back without its name, and one without a mark as before", () => {
    const hidden = renderToStaticMarkup(make(false));
    expect(hidden).toMatch(/back\.jpg/);
    expect(hidden).not.toMatch(new RegExp(`Mirror Force|${ID}`));
    expect(renderToStaticMarkup(make(undefined))).toMatch(new RegExp(`Mirror Force|${ID}`));
  });
});
