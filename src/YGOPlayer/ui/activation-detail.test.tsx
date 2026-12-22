import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HIDDEN_CARD_ID } from "ygo-core";
import { activatedEffectRanges, splitLineByRanges, type TextRange } from "../domain/activated-effect";
import { activationBanner } from "./components/activation-banner/activation-banner";
import { HighlightedDescription } from "./menus/select-card-highligh-menu";
import { canOpenCardDetail, openActivatedCardDetail } from "./open-card-detail";
import { nextMenus } from "./YGOUiController";
import { DefaultLogRow } from "./menus/duel-log/default-log";
import { DuelPerspectiveContext } from "./duel-perspective";
import type { YGODuel } from "../core/YGODuel";

/** Item 59: a click on the activation banner / a duel log activation row opens the card's detail, the activated effect underlined. */
const FAIMENA = {
  id: 1498449, name: "Dracotail Faimena", frameType: "effect", race: "Spellcaster", images: { small_url: "/f.jpg" },
  desc: "During the Main Phase (Quick Effect): You can discard this card; Fusion Summon 1 Dragon or Spellcaster Fusion Monster from your Extra Deck, using monsters from your hand or field. If this card is sent to the GY as material for a Fusion Summon: You can Set 1 \"Dracotail\" Spell/Trap from your Deck. You can only use each effect of \"Dracotail Faimena\" once per turn.",
};
const RAHU = {
  id: 32548318, name: "Rahu Dracotail", frameType: "spell", race: "Normal", images: { small_url: "/r.jpg" },
  desc: "Fusion Summon 1 \"Dracotail\" monster from your Extra Deck, using monsters from your hand, Deck, or field, also for the rest of this turn after this card resolves, you cannot Special Summon from the Extra Deck, except Fusion Monsters. You can only activate 1 \"Rahu Dracotail\" per turn.",
};
const ALTERNATOR = {
  id: 59921227, name: "Blitzclique - Alternator", frameType: "trap", race: "Continuous", images: { small_url: "/a.jpg" },
  desc: "Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control. You can only use each of the following effects of \"Blitzclique - Alternator\" once per turn. You can shuffle 1 other \"Blitzclique\" card from your hand or face-up field into the Deck; add 1 Thunder monster with a different name from your Deck to your hand. You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand.",
};
const FUWALOS = {
  id: 42141493, name: "Mulcharmy Fuwalos", frameType: "effect", race: "Winged Beast", images: { small_url: "/m.jpg" },
  desc: "If you control no cards (Quick Effect): You can discard this card; apply these effects this turn.\r\n● Each time your opponent Special Summons a monster(s) from the Deck and/or Extra Deck, immediately draw 1 card.\r\n● Once, during this End Phase, if the number of cards in your hand is more than the number of cards your opponent controls +6, you must randomly shuffle cards from your hand into the Deck so the number in your hand equals the number your opponent controls +6.\r\nYou can only activate 1 other \"Mulcharmy\" monster effect, the turn you activate this effect.",
};
const TWO_FIELD_EFFECTS = {
  id: 7, name: "Two Effects", frameType: "effect", images: { small_url: "/t.jpg" },
  desc: "During your Main Phase: You can draw 1 card. During your opponent's turn (Quick Effect): You can target 1 card; destroy it.",
};

const marked = (desc: string, ranges: TextRange[]) => ranges.map((r) => desc.slice(r.start, r.end));

describe("activatedEffectRanges", () => {
  it("Faimena from the hand: its hand effect, not its GY effect nor the once-per-turn rule", () => {
    expect(marked(FAIMENA.desc, activatedEffectRanges(FAIMENA, { zone: "H2-1" }))).toEqual([
      "During the Main Phase (Quick Effect): You can discard this card; Fusion Summon 1 Dragon or Spellcaster Fusion Monster from your Extra Deck, using monsters from your hand or field.",
    ]);
  });
  it("Faimena in the GY: its GY effect", () => {
    expect(marked(FAIMENA.desc, activatedEffectRanges(FAIMENA, { zone: "GY2" }))).toEqual([
      "If this card is sent to the GY as material for a Fusion Summon: You can Set 1 \"Dracotail\" Spell/Trap from your Deck.",
    ]);
  });
  it("Rahu Dracotail (one effect, a Normal Spell's activation): all of it", () => {
    expect(marked(RAHU.desc, activatedEffectRanges(RAHU, { zone: "S2-2", originZone: "H2-1" }))).toEqual([RAHU.desc]);
  });
  it("Alternator: a Set Trap flipped = its continuous text; from the GY = its GY effect", () => {
    expect(marked(ALTERNATOR.desc, activatedEffectRanges(ALTERNATOR, { zone: "S2-2", previousPosition: "facedown" })))
      .toEqual(["Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control."]);
    expect(marked(ALTERNATOR.desc, activatedEffectRanges(ALTERNATOR, { zone: "GY2", previousPosition: "faceup" })))
      .toEqual(["You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand."]);
    expect(marked(ALTERNATOR.desc, activatedEffectRanges(ALTERNATOR, { zone: "S2-2", previousPosition: "faceup" }))[0])
      .toMatch(/^You can shuffle 1 other/);
  });
  it("Mulcharmy (one effect, its ● lines and its own rule): all of it, across the line breaks, one span", () => {
    const r = activatedEffectRanges(FUWALOS, { zone: "H2-3" });
    expect(r).toHaveLength(1);
    expect(marked(FUWALOS.desc, r)[0]).toBe(FUWALOS.desc);
  });
  it("no derivation, no highlight: the place doesn't tell the effects apart, or no place", () => {
    expect(activatedEffectRanges(TWO_FIELD_EFFECTS, { zone: "M2-1" })).toEqual([]);
    expect(activatedEffectRanges(ALTERNATOR, {})).toEqual([]);
  });
  it("hidden info: nothing for a card the viewer can't see", () => {
    expect(activatedEffectRanges({ ...FAIMENA, id: HIDDEN_CARD_ID }, { zone: "H2-1" })).toEqual([]);
    expect(activatedEffectRanges({ ...FAIMENA, name: "" }, { zone: "H2-1" })).toEqual([]);
    expect(activatedEffectRanges(null, { zone: "H2-1" })).toEqual([]);
  });
});

describe("splitLineByRanges", () => {
  it("cuts a line at the span's edges, offsets in the whole text", () => {
    expect(splitLineByRanges("abcdef", 10, [{ start: 12, end: 14 }])).toEqual([
      { text: "ab", marked: false }, { text: "cd", marked: true }, { text: "ef", marked: false },
    ]);
    expect(splitLineByRanges("abc", 0, [])).toEqual([{ text: "abc", marked: false }]);
    expect(splitLineByRanges("abc", 5, [{ start: 0, end: 20 }])).toEqual([{ text: "abc", marked: true }]);
  });
});

describe("the card detail's text, the activated effect marked", () => {
  it("marks just the activated clause; the rest is plain text, a line per row", () => {
    const html = renderToStaticMarkup(<HighlightedDescription desc={FAIMENA.desc} ranges={activatedEffectRanges(FAIMENA, { zone: "H2-1" })} />);
    expect(html.match(/<mark/g)).toHaveLength(1);
    expect(html).toContain('<mark class="ygo-md-activated-effect">During the Main Phase (Quick Effect)');
    expect(html).toContain("<span> If this card is sent to the GY");
  });
  it("Mulcharmy's lines stay rows, each marked", () => {
    const html = renderToStaticMarkup(<HighlightedDescription desc={FUWALOS.desc} ranges={activatedEffectRanges(FUWALOS, { zone: "H2-3" })} />);
    expect(html.match(/<div>/g)).toHaveLength(4);
    expect(html.match(/<mark/g)).toHaveLength(4);
    expect(html).not.toContain("<span>");
  });
});

describe("opening the card detail from an activation", () => {
  const fakeDuel = () => ({ events: { dispatch: vi.fn() } });

  it("opens the existing card detail dialog with the highlight", () => {
    const duel = fakeDuel();
    const highlight = activatedEffectRanges(FAIMENA, { zone: "H2-1" });
    expect(openActivatedCardDetail(duel as never, FAIMENA as never, highlight)).toBe(true);
    expect(duel.events.dispatch).toHaveBeenCalledWith("set-ui-menu", {
      group: "card-highlight", type: "selected-card-highlight", data: { duel, card: FAIMENA, highlight, thinking: true },
    });
  });
  it("no derivation: the dialog opens without a highlight", () => {
    const duel = fakeDuel();
    openActivatedCardDetail(duel as never, TWO_FIELD_EFFECTS as never, []);
    expect(duel.events.dispatch.mock.calls[0][1].data.highlight).toBeUndefined();
  });
  it("a hidden card: no dialog", () => {
    const duel = fakeDuel();
    expect(openActivatedCardDetail(duel as never, { ...FAIMENA, id: HIDDEN_CARD_ID } as never, [])).toBe(false);
    expect(openActivatedCardDetail(duel as never, { ...FAIMENA, id: 0, name: "" } as never, [])).toBe(false);
    expect(openActivatedCardDetail(duel as never, undefined, [])).toBe(false);
    expect(duel.events.dispatch).not.toHaveBeenCalled();
    expect(canOpenCardDetail(null)).toBe(false);
  });
  it("closing it touches only the dialog: the prompt and other menus stay as they were", () => {
    const open = nextMenus([{ group: "game-overlay", type: "duel-log", data: {}, visible: true }], {
      kind: "set", menu: { group: "card-highlight", type: "selected-card-highlight", data: {} },
    });
    expect(open.map((m) => m.type)).toEqual(["duel-log", "selected-card-highlight"]);
    const closed = nextMenus(open, { kind: "close", group: "card-highlight" });
    expect(closed).toEqual([{ group: "game-overlay", type: "duel-log", data: {}, visible: true }]);
  });
  it("the banner carries the card and its highlight; a hidden card gets no banner at all", () => {
    const on = { isOpponent: true, enabled: true, recovering: false };
    const highlight = activatedEffectRanges(RAHU, { zone: "S2-2", originZone: "H2-1" });
    const b = activationBanner({ cardId: RAHU.id, name: RAHU.name, frameType: "spell", player: 1, chainLink: 1, desc: RAHU.desc, card: RAHU as never, highlight }, on);
    expect(b?.card).toBe(RAHU);
    expect(b?.highlight).toBe(highlight);
    expect(activationBanner({ cardId: HIDDEN_CARD_ID, player: 1, card: RAHU as never }, on)).toBeNull();
  });
});

describe("a duel log activation row opens the detail", () => {
  const row = (log: object, card: object | null) => {
    const ygo: any = { state: { getCardData: () => card } };
    const duel: any = { createCdnUrl: (p: string) => p, cardBackUrl: () => "/images/card_back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url }, gameActions: { setSelectedCard: vi.fn() }, events: { dispatch: vi.fn() }, config: { options: {} } };
    const perspective: any = { getPlayerCssIndex: (p: number) => p, isPlayerPOV: () => true, playerIndex: 0 };
    return renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective}>
        <DefaultLogRow duel={duel as YGODuel} ygo={ygo} log={{ type: "Activate", player: 1, commandId: 1, id: card ? (card as { id: number }).id : 1, ...log } as never} />
      </DuelPerspectiveContext.Provider>,
    );
  };
  it("a face-up activation row is a button that shows the card", () => {
    const html = row({ zone: "H2-1", position: "faceup", chainLink: 1 }, FAIMENA);
    expect(html).toContain('aria-label="Dracotail Faimena: show the card"');
    expect(html).toContain("ygo-duel-log-open-detail");
  });
  it("a face-down row or a hidden card: no button", () => {
    expect(row({ zone: "M2-1", position: "facedown", chainLink: 1 }, FAIMENA)).not.toContain("ygo-duel-log-open-detail");
    expect(row({ zone: "H2-1", position: "faceup", chainLink: 1 }, { ...FAIMENA, id: 0, name: "" })).not.toContain("ygo-duel-log-open-detail");
  });
  it("other rows: no button", () => {
    expect(row({ type: "Send To GY", zone: "GY2" }, FAIMENA)).not.toContain("ygo-duel-log-open-detail");
  });
});
