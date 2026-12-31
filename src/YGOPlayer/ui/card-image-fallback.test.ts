import { describe, expect, it } from "vitest";
import { applyImageFallback, cardImageFallbacks, isTokenCard, onCardImageError, tokenTileUrl } from "./card-image-fallback";

const duel = { createCdnUrl: (path: string) => `https://cdn.test${path}` };
const NIBIRU_TOKEN = { name: "Primal Being Token", type: "Token", typeline: ["Rock", "Token"], frameType: "token", atk: 3000, def: 3000 };

/** An <img> as far as the fallback touches it. */
function fakeImg(src: string) {
  const img = { dataset: {} as Record<string, string>, src, getAttribute: (name: string) => (name === "src" ? img.src : null) };
  return img as unknown as HTMLImageElement & { src: string };
}

describe("card image fallbacks (item 38)", () => {
  it("knows a token by its frame, type or typeline", () => {
    expect(isTokenCard(NIBIRU_TOKEN)).toBe(true);
    expect(isTokenCard({ typeline: ["Token", "Normal"] })).toBe(true);
    expect(isTokenCard({ type: "Effect Monster", frameType: "effect" })).toBe(false);
    expect(isTokenCard(undefined)).toBe(false);
  });

  it("a token: the field's token image, then a drawn tile; a card nobody named: the card back", () => {
    const [tokenImage, tile] = cardImageFallbacks(duel, NIBIRU_TOKEN);
    expect(tokenImage).toBe("https://cdn.test/images/token.jpg");
    expect(tile).toMatch(/^data:image\/svg\+xml/);
    const svg = decodeURIComponent(tile.split(",")[1]);
    expect(svg).toContain("Primal Being Token");
    expect(svg).toContain("ATK 3000 / DEF 3000");
    expect(svg).toContain(">Token<");
    expect(cardImageFallbacks(duel, null)).toEqual(["https://cdn.test/images/card_back.png"]);
  });

  it("the tile escapes the name and shows ? for an unknown stat", () => {
    const svg = decodeURIComponent(tokenTileUrl({ name: "<b>&Token", atk: null, def: -1 }).split(",")[1]);
    expect(svg).toContain("&lt;b&gt;&amp;Token");
    expect(svg).toContain("ATK ? / DEF ?");
  });

  it("an image error steps through the chain once each, then stays (never a broken image loop)", () => {
    const img = fakeImg("https://cdn.test/images/cards/27204312.jpg");
    const chain = cardImageFallbacks(duel, NIBIRU_TOKEN);
    expect(applyImageFallback(img, chain)).toBe(true);
    expect(img.src).toBe(chain[0]);
    expect(applyImageFallback(img, chain)).toBe(true);
    expect(img.src).toBe(chain[1]);
    expect(applyImageFallback(img, chain)).toBe(false);
    expect(img.src).toBe(chain[1]);
  });

  it("a known card without its picture: its name, frame and stats, never the card back (DU-55)", () => {
    const img = fakeImg("https://cdn.test/images/cards/1.jpg");
    const card = { id: 1, name: "Blue-Eyes White Dragon", type: "Normal Monster", frameType: "normal", atk: 3000, def: 2500 };
    onCardImageError(duel, card)({ currentTarget: img } as any);
    expect(img.src).toMatch(/^data:image\/svg\+xml/);
    const svg = decodeURIComponent(img.src.split(",")[1]);
    for (const text of ["Blue-Eyes White", "Dragon", "Normal Monster", "ATK 3000 / DEF 2500"]) expect(svg).toContain(text);
  });

  it("a card this viewer does not know stays a card back: no card, a placeholder, a card without a name", () => {
    const back = ["https://cdn.test/images/card_back.png"];
    expect(cardImageFallbacks(duel, null)).toEqual(back);
    expect(cardImageFallbacks(duel, { id: 0, name: "Unknown Card", type: "Unknown", frameType: "unknown" })).toEqual(back);
    expect(cardImageFallbacks(duel, { id: 7, name: " " })).toEqual(back);
  });

  it("an <img> that shows another card later gets that card's chain from the start", () => {
    const img = fakeImg("https://cdn.test/images/cards/1.jpg");
    const fail = (card: object) => onCardImageError(duel, card)({ currentTarget: img } as never);
    const known = (name: string) => ({ id: 1, name, type: "Normal Monster", frameType: "normal", typeline: [], atk: 1, def: 1 });
    fail(known("One"));
    expect(img.src).toMatch(/^data:image\/svg\+xml/);
    img.src = "https://cdn.test/images/cards/2.jpg"; // React gives the same node a new card
    fail(known("Two"));
    expect(decodeURIComponent(img.src)).toContain("Two");
  });
});

describe("a small file that fails", () => {
  it("goes to the card's full file, then to its tile", () => {
    const duel = { createCdnUrl: (path: string) => `https://cdn.test${path}` };
    const card = { id: 5, name: "Marauding Captain", type: "Effect Monster" };
    const img = { dataset: {}, src: "https://cdn.test/images/cards_small/5.jpg", getAttribute: () => img.src } as unknown as HTMLImageElement;
    const fail = () => onCardImageError(duel, card)({ currentTarget: img } as never);
    fail();
    expect(img.src).toBe("https://cdn.test/images/cards/5.jpg");
    fail();
    expect(decodeURIComponent(img.src)).toContain("Marauding Captain");
  });
});
