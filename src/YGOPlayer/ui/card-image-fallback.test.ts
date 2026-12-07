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

  it("a token: the field's token image, then a drawn tile; any other card: the card back", () => {
    const [tokenImage, tile] = cardImageFallbacks(duel, NIBIRU_TOKEN);
    expect(tokenImage).toBe("https://cdn.test/images/token.jpg");
    expect(tile).toMatch(/^data:image\/svg\+xml/);
    const svg = decodeURIComponent(tile.split(",")[1]);
    expect(svg).toContain("Primal Being Token");
    expect(svg).toContain("ATK 3000 / DEF 3000");
    expect(svg).toContain(">Token<");
    expect(cardImageFallbacks(duel, { name: "Ash Blossom", type: "Effect Monster" })).toEqual(["https://cdn.test/images/card_back.png"]);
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

  it("onCardImageError: a missing card image becomes the card back", () => {
    const img = fakeImg("https://cdn.test/images/cards/1.jpg");
    onCardImageError(duel, { name: "Missing", type: "Spell Card" })({ currentTarget: img } as any);
    expect(img.src).toBe("https://cdn.test/images/card_back.png");
  });
});
