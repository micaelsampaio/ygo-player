/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { afterEach, beforeEach, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";
import { EventBus } from "../../../scripts/event-bus";
import { plateStyle, usePlatePlacement } from "./use-plate-placement";
import { installMiniDom } from "./mini-dom.test-helper";

const zone = (x: number, y: number) => {
  const gameObject = new THREE.Mesh(new THREE.BoxGeometry(3, 3.75, 0.2));
  gameObject.position.set(x, y, 0);
  return { gameObject };
};
const field = (s: number) => ({
  monsterZone: [zone(0, 4 * s)], spellTrapZone: [zone(0, 8 * s)], fieldZone: zone(-11.5, 5 * s),
  mainDeck: zone(-11.5 * s, 10 * s), extraDeck: zone(11.5 * s, 10 * s), graveyard: zone(-11.5 * s, 7 * s), banishedZone: zone(-11.5 * s, 4 * s),
  hand: {
    getCardsRotation: () => new THREE.Vector3(),
    getCardsTransforms: (n: number) => Array.from({ length: n }, (_, i) => ({ position: new THREE.Vector3((i - (n - 1) / 2) * 2.4, 11 * s, 6), scale: new THREE.Vector3(1, 1, 1) })),
  },
});
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
/** The window and the camera, as YGOPlayerCore.updateCamera fits it. */
const turnTo = (innerWidth: number, innerHeight: number) => {
  Object.assign(window, { innerWidth, innerHeight });
  camera.aspect = innerWidth / innerHeight;
  const half = Math.tan((75 * Math.PI) / 360);
  camera.position.set(0, 0, Math.max(12.5 / half, 13 / half / camera.aspect) * 1.05);
  camera.updateProjectionMatrix();
};
const duel: any = {
  core: { camera, isMobileLayout: true, events: new EventBus<any>() }, events: new EventBus<any>(), config: { gameMode: "DUEL" },
  fields: [field(-1), field(1)], perspective: { localSide: 0, otherSide: 1, isPlayerPOV: (side: number) => side === 0 },
};

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); });

function Place({ own }: { own: boolean }) {
  const place = usePlatePlacement(duel, own);
  return <>{`${place?.shape} ${place?.edge}|`}</>;
}

it("a phone that is turned: the plates leave the hands and go beside the board (DU-32)", () => {
  turnTo(390, 664);
  root = createRoot(dom.container as never);
  act(() => root.render(<><Place own /><Place own={false} /></>));
  expect(dom.container.textContent).toBe("stack bottom|stack top|");
  turnTo(844, 390);
  act(() => duel.core.events.dispatch("resize"));
  expect(dom.container.textContent).toBe("column bottom|column top|");
});

it("the plate's styles know the free strip left of it: the opponent's sign goes there", () => {
  const place = { shape: "stack", left: 164, width: 218, edge: "top", offset: 20, avatar: true, lpSize: 27 } as const;
  expect(plateStyle(place)).toMatchObject({ left: 164, "--ygo-plate-left": "164px" });
});
