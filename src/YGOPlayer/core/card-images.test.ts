import { describe, expect, it } from "vitest";
import {
  CARD_IMAGE_MODE_STORAGE_KEY,
  fullCardImageUrl,
  prefersSmallCardImages,
  resolveCardImageMode,
  smallCardImageUrl,
  smallImageIsEnough,
  smallImageFitsLists,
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

describe("smallImageIsEnough", () => {
  const view = { height: 900, fov: 75, pixelRatio: 1 };

  it("while a revealed card stretches the small file (391 pixels high) by an eighth at most", () => {
    expect(smallImageIsEnough(view)).toBe(true); // 367 pixels
    expect(smallImageIsEnough({ ...view, height: 1080 })).toBe(true); // 440
    expect(smallImageIsEnough({ ...view, height: 1117 })).toBe(false); // 455
    expect(smallImageIsEnough({ ...view, height: 1440 })).toBe(false); // 586
    expect(smallImageIsEnough({ ...view, fov: 40 })).toBe(false); // a closer view
  });

  it("goes by the screen's pixels for the 100px cards of the lists", () => {
    expect(smallImageIsEnough({ ...view, pixelRatio: 2 })).toBe(true);
    expect(smallImageIsEnough({ ...view, pixelRatio: 3 })).toBe(false);
  });
});

describe("smallImageFitsLists", () => {
  it("up to the small file's 268 pixels for Card Info's 109px, unless the full images are asked for", () => {
    expect(smallImageFitsLists("auto", 1)).toBe(true);
    expect(smallImageFitsLists("auto", 2)).toBe(true);
    expect(smallImageFitsLists("auto", 2.5)).toBe(false);
    expect(smallImageFitsLists("auto", 3)).toBe(false);
    expect(smallImageFitsLists("full", 1)).toBe(false);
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
