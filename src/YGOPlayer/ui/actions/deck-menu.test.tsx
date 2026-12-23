import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeckMenu } from "./deck-menu";

function labels({ hidden, room }: { hidden: boolean; room: string | null }): string[] {
  const mainDeck = [{ id: hidden ? 0 : 1 }, { id: hidden ? 0 : 2 }];
  const duel: any = {
    ygo: { state: { fields: [{ mainDeck }] } },
    perspective: { isPlayerPOV: () => true },
    serverActions: { room: { id: () => room } },
    events: { on: vi.fn(), off: vi.fn(), dispatch: vi.fn() },
    gameActions: {},
  };
  const html = renderToStaticMarkup(<DeckMenu duel={duel} deck={{ player: 0 } as never} clearAction={vi.fn()} mouseEvent={{} as never} />);
  return [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
}

describe("DeckMenu", () => {
  it("starts with Draw, then the deck's cards; Mill is spelled out", () => {
    expect(labels({ hidden: true, room: "r1" })).toEqual(["Draw", "Look through the deck", "Shuffle Deck", "Mill", "-", "+"]);
    expect(labels({ hidden: false, room: null })).toEqual(["Draw", "Look through the deck", "Shuffle Deck", "Mill", "-", "+"]);
  });

  it("a deck you see in full, in a room: the list and the server's search are told apart", () => {
    expect(labels({ hidden: false, room: "r1" }).slice(0, 3)).toEqual(["Draw", "Look through the deck", "Search the deck"]);
  });
});
