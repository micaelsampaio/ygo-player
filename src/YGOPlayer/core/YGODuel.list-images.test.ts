/* eslint-disable @typescript-eslint/no-explicit-any -- the canvas, the window and the renderer are stubs */
/** Which card files the lists of a duel use on the screen it opens on: the real constructor. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

beforeEach(() => {
  vi.stubGlobal("window", Object.assign(new EventTarget(), { devicePixelRatio: 1, innerWidth: 2560, innerHeight: 1440 }));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { createElement: () => ({ style: {}, getContext: () => null }), documentElement: { style: { setProperty() {} } } }));
});
afterEach(() => vi.unstubAllGlobals());

function listFile(pixelRatio: number, cardImages?: "full") {
  (window as any).devicePixelRatio = pixelRatio;
  const canvas = Object.assign(new EventTarget(), { width: 2560, height: 1440 }) as any;
  const client = { send() {}, onMessage() {}, onDisconnect() {}, on() {}, off() {} } as any;
  const duel = new YGODuel({ canvas, client, config: { cdnUrl: "https://cdn", cardImages, options: {} } as any });
  return duel.assets.listImageUrl({ images: { small_url: "https://cdn/images/cards/1.jpg" } } as any);
}

it("the lists of a duel use the small files where those are sharp, unless the host asks for full ones", () => {
  expect(listFile(2)).toBe("https://cdn/images/cards_small/1.jpg");
  expect(listFile(3)).toBe("https://cdn/images/cards/1.jpg");
  expect(listFile(1, "full")).toBe("https://cdn/images/cards/1.jpg");
});
