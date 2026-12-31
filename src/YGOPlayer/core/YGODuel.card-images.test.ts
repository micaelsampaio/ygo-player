/* eslint-disable @typescript-eslint/no-explicit-any -- the canvas, the window and the renderer are stubs */
/** Which card files a duel uses on the screen it opens on: the real constructor. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGODuel } from "./YGODuel";

vi.mock("./YGOPlayerCore", async () => {
  const THREE = await import("three");
  const { EventBus } = await import("../scripts/event-bus");
  return {
    globalUniforms: { time: { value: 0 } },
    YGOPlayerCore: class {
      events = new EventBus();
      scene = new THREE.Scene();
      sceneOverlay = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(75);
      timeScale = 1;
      renderer = { setAnimationLoop() {}, domElement: new EventTarget() };
      textureLoader = { load: () => new THREE.Texture() };
    },
  };
});
const main = { frameType: "effect", images: { small_url: "https://cdn/images/cards/1.jpg" } } as any;
const extra = { frameType: "link", images: { small_url: "https://cdn/images/cards/2.jpg" } } as any;
const SMALL = "https://cdn/images/cards_small/1.jpg", FULL = "https://cdn/images/cards/1.jpg";

beforeEach(() => {
  const page = Object.assign(new EventTarget(), { devicePixelRatio: 1, innerWidth: 1440, innerHeight: 900 });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { createElement: () => ({ style: {}, getContext: () => null }), documentElement: { style: { setProperty() {} } } }));
});
afterEach(() => vi.unstubAllGlobals());

/** A duel in a window of `height`, on a screen of `screen` (null: the browser doesn't say). */
function open(height: number, screen: number | null, cardImages?: "auto" | "small" | "full") {
  Object.assign(window, { innerHeight: height, screen: screen === null ? undefined : { height: screen } });
  const canvas = Object.assign(new EventTarget(), { width: 1440, height }) as any;
  const client = { send() {}, onMessage() {}, onDisconnect() {}, on() {}, off() {} } as any;
  const duel = new YGODuel({ canvas, client, config: { cdnUrl: "https://cdn", cardImages, options: {} } as any });
  const resize = (to: number) => { canvas.height = to; (window as any).innerHeight = to; duel.core.events.dispatch("resize"); };
  return { resize, file: (c = main) => duel.assets.cardImageUrl(c) };
}

describe("the card files of a duel", () => {
  it("small for the main deck on a screen up to 1080 high, full for the Extra Deck", () => {
    const fits = open(950, 1080);
    expect(fits.file()).toBe(SMALL);
    expect(fits.file(extra)).toBe(extra.images.small_url);
  });

  it("full on a taller screen, also in a low window: it can grow", () => {
    expect(open(700, 1440).file()).toBe(FULL);
  });

  it("by the board's height when the screen's is unknown", () => {
    expect(open(900, null).file()).toBe(SMALL);
    expect(open(1300, null).file()).toBe(FULL);
  });

  it("the host's mode comes first", () => {
    expect(open(900, 900, "full").file()).toBe(FULL);
    expect(open(2160, 2160, "small").file()).toBe(SMALL);
  });

  it("the choice stays when the window changes size", () => {
    const low = open(900, 1080);
    low.resize(1080);
    expect(low.file()).toBe(SMALL);
    const tall = open(1300, 1440);
    tall.resize(600);
    expect(tall.file()).toBe(FULL);
  });

  it("full from then on when the window moves to a taller screen and changes size there", () => {
    const { resize, file } = open(900, 1080);
    Object.assign(window, { screen: { height: 1440 } });
    resize(1300);
    expect(file()).toBe(FULL);
    Object.assign(window, { screen: { height: 1080 } });
    resize(900);
    expect(file()).toBe(FULL);
  });

  it("small still when the browser is zoomed out: the window counts more pixels, the screen does not", () => {
    const { resize, file } = open(900, 1080);
    resize(1800);
    expect(file()).toBe(SMALL);
  });

  it("a phone uses the small files for every card", () => {
    (window as any).innerWidth = 390;
    expect(open(844, 844).file(extra)).toBe("https://cdn/images/cards_small/2.jpg");
  });
});
