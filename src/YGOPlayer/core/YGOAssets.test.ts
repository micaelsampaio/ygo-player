import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { YGOAssets } from "./YGOAssets";
import type { YGODuel } from "./YGODuel";

type OnLoad = (texture: THREE.Texture) => void;
type OnError = (error: unknown) => void;

/** TextureLoader stand-in: returns a Texture right away and finishes when the test says so. */
function makeLoader() {
  const pending: { url: string; texture: THREE.Texture; onLoad: OnLoad; onError: OnError }[] = [];
  const load = vi.fn((url: string, onLoad: OnLoad, _onProgress: unknown, onError: OnError) => {
    const texture = new THREE.Texture();
    pending.push({ url, texture, onLoad, onError });
    return texture;
  });
  return { load, pending };
}

function makeAssets() {
  const loader = makeLoader();
  const duel = { core: { textureLoader: { load: loader.load } } } as unknown as YGODuel;
  return { assets: new YGOAssets(duel), loader };
}

describe("YGOAssets texture cache", () => {
  it("shares one Texture between requests made while it is still loading", () => {
    const { assets, loader } = makeAssets();

    const a = assets.getTexture("card.jpg");
    const b = assets.getTexture("card.jpg");

    expect(loader.load).toHaveBeenCalledTimes(1);
    expect(b).toBe(a);

    loader.pending[0].onLoad(a);
    expect(assets.getTexture("card.jpg")).toBe(a);
    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  it("loadTexture joins an in-flight getTexture load and resolves with the same Texture", async () => {
    const { assets, loader } = makeAssets();
    const texture = assets.getTexture("card.jpg");

    const loaded = assets.loadTexture("card.jpg");
    loader.pending[0].onLoad(texture);

    await expect(loaded).resolves.toBe(texture);
    expect(loader.load).toHaveBeenCalledTimes(1);
    // Once loaded, later calls resolve straight from the cache.
    await expect(assets.loadTexture("card.jpg")).resolves.toBe(texture);
    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  it("loadTextures de-duplicates repeated urls", async () => {
    const { assets, loader } = makeAssets();

    const all = assets.loadTextures(["a.jpg", "b.jpg", "a.jpg"]);
    expect(loader.load).toHaveBeenCalledTimes(2);
    loader.pending.forEach(p => p.onLoad(p.texture));

    await all;
    expect(assets.getTexture("a.jpg")).toBe(loader.pending[0].texture);
  });

  it("drops a failed load from the cache so the next request retries", async () => {
    const { assets, loader } = makeAssets();
    const first = assets.getTexture("missing.jpg");
    const loaded = assets.loadTexture("missing.jpg");

    loader.pending[0].onError(new Error("404"));

    await expect(loaded).rejects.toThrow("404");
    const retry = assets.getTexture("missing.jpg");
    expect(retry).not.toBe(first);
    expect(loader.load).toHaveBeenCalledTimes(2);
  });

  it("says the images finished loading once none is on its way", () => {
    const { assets, loader } = makeAssets();
    expect(assets.imagesLoaded()).toBe(false); // nothing loaded yet

    assets.getTexture("a.jpg");
    assets.getTexture("b.jpg");
    expect(assets.texturesPending).toBe(2);
    loader.pending[0].onLoad(loader.pending[0].texture);
    expect(assets.imagesLoaded()).toBe(false);

    loader.pending[1].onError(new Error("404")); // a failed image is done too
    expect(assets.texturesPending).toBe(0);
    expect(assets.imagesLoaded()).toBe(true);

    assets.getTexture("c.jpg"); // a new card drawn: loading again
    expect(assets.imagesLoaded()).toBe(false);
  });
});

describe("YGOAssets images", () => {
  it("loadImage shares the texture's single download: one request per url, in flight or done", async () => {
    const { assets, loader } = makeAssets();
    const texture = assets.getTexture("card_icons.png");
    const a = assets.loadImage("card_icons.png");
    const b = assets.loadImage("card_icons.png");
    expect(loader.load).toHaveBeenCalledTimes(1);

    const img = {} as HTMLImageElement;
    texture.image = img;
    loader.pending[0].onLoad(texture);

    await expect(a).resolves.toBe(img);
    await expect(b).resolves.toBe(img);
    expect(assets.getImage("card_icons.png")).toBe(img);
    await assets.loadImages("card_icons.png", "card_icons.png");
    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  it("loadImage rejects (and loadImages settles) when the download fails", async () => {
    const { assets, loader } = makeAssets();
    const loaded = assets.loadImage("missing.png");
    const settled = assets.loadImages("missing.png");
    loader.pending[0].onError(new Error("404"));
    await expect(loaded).rejects.toThrow("cant load image from missing.png");
    await expect(settled).resolves.toBeUndefined();
  });
});

describe("YGOAssets card textures", () => {
  const card = { images: { url: "", small_url: "https://cdn/images/cards/42.jpg" } };

  it("draws the full image by default", () => {
    const { assets, loader } = makeAssets();
    assets.getCardTexture(card);
    expect(loader.load.mock.calls[0][0]).toBe("https://cdn/images/cards/42.jpg");
  });

  it("draws the cards_small variant when smallCardImages is on", () => {
    const { assets, loader } = makeAssets();
    assets.smallCardImages = true;
    expect(assets.cardImageUrl(card)).toBe("https://cdn/images/cards_small/42.jpg");
    const texture = assets.getCardTexture(card);
    expect(loader.load.mock.calls[0][0]).toBe("https://cdn/images/cards_small/42.jpg");
    expect(assets.getCardTexture(card)).toBe(texture);
    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  it("by drawn size: the small file for a main deck card, the full image for an Extra Deck one", () => {
    const { assets } = makeAssets();
    assets.smallMainDeckImages = true;
    expect(assets.cardImageUrl({ ...card, frameType: "effect" })).toBe("https://cdn/images/cards_small/42.jpg");
    expect(assets.cardImageUrl({ ...card, frameType: "effect_pendulum" })).toBe("https://cdn/images/cards_small/42.jpg");
    for (const frameType of ["fusion", "synchro", "xyz", "xyz_pendulum", "link"]) {
      expect(assets.cardImageUrl({ ...card, frameType })).toBe("https://cdn/images/cards/42.jpg");
    }
  });

  it("a missing small variant falls back to the full image in the same Texture", async () => {
    const { assets, loader } = makeAssets();
    assets.smallCardImages = true;
    const texture = assets.getCardTexture(card);
    const loaded = assets.loadCardTexture(card);

    loader.pending[0].onError(new Error("404"));
    expect(loader.pending[1].url).toBe("https://cdn/images/cards/42.jpg");
    const full = loader.pending[1].texture;
    full.image = { width: 813 } as unknown as HTMLImageElement;
    loader.pending[1].onLoad(full);

    await expect(loaded).resolves.toBe(texture);
    expect(texture.image).toBe(full.image);
    expect(assets.getCardTexture(card)).toBe(texture);
  });

  it("the card back has no small variant: a failure is a plain failure", async () => {
    const { assets, loader } = makeAssets();
    assets.smallCardImages = true;
    const loaded = assets.loadTexture("https://cdn/images/card_back.png");
    loader.pending[0].onError(new Error("404"));
    await expect(loaded).rejects.toThrow("404");
    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  describe("a picture that does not load (DU-55)", () => {
    const known = { ...card, id: 42, name: "Time Wizard", type: "Effect Monster", frameType: "effect", atk: 500, def: 400 };
    const svgOf = (url: string) => decodeURIComponent(url.split(",")[1]);

    it("draws the card's name and frame into the same Texture, and asks for the picture again next time", async () => {
      const { assets, loader } = makeAssets();
      assets.smallCardImages = true;
      const texture = assets.getCardTexture(known);
      const loaded = assets.loadCardTexture(known);
      loader.pending[0].onError(new Error("404"));
      loader.pending[1].onError(new Error("404"));
      expect(svgOf(loader.pending[2].url)).toContain("Time Wizard");
      const drawn = loader.pending[2].texture;
      drawn.image = { width: 268 } as unknown as HTMLImageElement;
      loader.pending[2].onLoad(drawn);

      await expect(loaded).resolves.toBe(texture);
      expect(texture.image).toBe(drawn.image);
      expect(assets.imagesLoaded()).toBe(true);
      assets.getCardTexture(known);
      expect(loader.pending[3].url).toBe("https://cdn/images/cards_small/42.jpg");
    });

    it("a hidden card never gets a name, not even once it is revealed in place", () => {
      const { assets, loader } = makeAssets();
      const back = { url: "", small_url: "https://cdn/images/card_back.png" };
      const hidden = { images: back, id: 0, name: "Unknown Card", frameType: "unknown" };
      assets.getCardTexture(hidden);
      Object.assign(hidden, { id: 42, name: "Time Wizard", frameType: "effect", images: card.images });
      loader.pending[0].onError(new Error("404"));
      expect(loader.load.mock.calls.map(([url]) => url)).toEqual(["https://cdn/images/card_back.png"]);
    });
  });
});

describe("the file a list tile uses", () => {
  const FULL = "https://cdn/images/cards/42.jpg", SMALL = "https://cdn/images/cards_small/42.jpg";
  const card = { id: 42, images: { small_url: FULL } } as unknown as Parameters<YGOAssets["listImageUrl"]>[0];
  const make = () => { const made = makeAssets(); made.assets.smallListImages = true; return made; };

  it("is the small one, and stays it when the board loads the full one later", () => {
    const { assets } = make();
    expect(assets.listImageUrl(card)).toBe(SMALL);
    assets.getTexture(FULL);
    expect(assets.listImageUrl(card)).toBe(SMALL);
  });

  it("is the full one when the board has that already: no second download", () => {
    const { assets } = make();
    assets.getTexture(FULL);
    expect(assets.listImageUrl(card)).toBe(FULL);
  });

  it("is the board's own when the small one is not sharp enough, or the board uses the small one", () => {
    const { assets } = makeAssets();
    expect(assets.listImageUrl(card)).toBe(FULL);
    assets.smallCardImages = true;
    expect(assets.listImageUrl(card)).toBe(SMALL);
  });

  it("leaves a picture without a small file alone", () => {
    const { assets } = make();
    expect(assets.listImageUrl({ images: { small_url: "https://cdn/images/token.jpg" } } as typeof card)).toBe("https://cdn/images/token.jpg");
  });
});
