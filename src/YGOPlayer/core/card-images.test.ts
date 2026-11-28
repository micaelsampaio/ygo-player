import { describe, expect, it } from "vitest";
import {
  CARD_IMAGE_MODE_STORAGE_KEY,
  fullCardImageUrl,
  prefersSmallCardImages,
  resolveCardImageMode,
  smallCardImageUrl,
} from "./card-images";

const CDN = "https://cdn.ygo101.com";

describe("card image urls", () => {
  it("maps a full card image to its cards_small variant and back", () => {
    const full = `${CDN}/images/cards/89631139.jpg`;
    const small = `${CDN}/images/cards_small/89631139.jpg`;
    expect(smallCardImageUrl(full)).toBe(small);
    expect(fullCardImageUrl(small)).toBe(full);
  });

  it("leaves the card back, tokens and unknown urls alone", () => {
    for (const url of [`${CDN}/images/card_back.png`, `${CDN}/images/tokens/token_1.jpg`, "/placeholder.png"]) {
      expect(smallCardImageUrl(url)).toBe(url);
      expect(fullCardImageUrl(url)).toBeNull();
    }
  });
});

describe("prefersSmallCardImages", () => {
  const desktop = { width: 1440, height: 900 };
  const phone = { width: 390, height: 844 };

  it("auto: small on phones (portrait and landscape), full on desktops", () => {
    expect(prefersSmallCardImages("auto", phone)).toBe(true);
    expect(prefersSmallCardImages("auto", { width: 844, height: 390 })).toBe(true);
    expect(prefersSmallCardImages("auto", desktop)).toBe(false);
  });

  it("auto: small on data saver and slow connections, even on a big screen", () => {
    expect(prefersSmallCardImages("auto", { ...desktop, saveData: true })).toBe(true);
    expect(prefersSmallCardImages("auto", { ...desktop, effectiveType: "3g" })).toBe(true);
    expect(prefersSmallCardImages("auto", { ...desktop, effectiveType: "4g" })).toBe(false);
  });

  it("small and full force one size", () => {
    expect(prefersSmallCardImages("small", desktop)).toBe(true);
    expect(prefersSmallCardImages("full", phone)).toBe(false);
  });
});

describe("resolveCardImageMode", () => {
  const storage = (value: string | null) => ({ getItem: (key: string) => (key === CARD_IMAGE_MODE_STORAGE_KEY ? value : null) });

  it("is the host's mode, auto by default", () => {
    expect(resolveCardImageMode(undefined, storage(null))).toBe("auto");
    expect(resolveCardImageMode("full", storage(null))).toBe("full");
  });

  it("a device override in localStorage wins; junk and blocked storage are ignored", () => {
    expect(resolveCardImageMode("small", storage("full"))).toBe("full");
    expect(resolveCardImageMode("small", storage("tiny"))).toBe("small");
    const blocked = { getItem: () => { throw new Error("SecurityError"); } };
    expect(resolveCardImageMode("small", blocked)).toBe("small");
  });
});
