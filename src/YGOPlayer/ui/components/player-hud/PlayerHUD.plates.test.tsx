/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";
import { YGOClientType, YGOPlayerState } from "ygo-core";
import { YGOPerspective } from "../../../core/YGOPerspective";
import { EventBus } from "../../../scripts/event-bus";
import { PlayerHUD } from "./PlayerHUD";
import { findAll, installMiniDom, type MiniElement } from "./mini-dom.test-helper";

const zoneAt = (x: number, y: number) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(3, 3.75, 0.2));
  mesh.position.set(x, y, 0);
  return { gameObject: mesh };
};

/** A duel on a real camera, fitted to a phone like YGOPlayerCore.updateCamera does. */
function duelOn(width: number, height: number) {
  const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
  const fit = (w: number, h: number) => {
    camera.aspect = w / h;
    const half = Math.tan((75 * Math.PI) / 360);
    camera.position.set(0, 0, Math.max(12.5 / half, 13 / half / camera.aspect) * 1.05);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };
  fit(width, height);
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const field = (player: number) => {
    const s = player === 0 ? -1 : 1;
    return {
      monsterZone: [zoneAt(0, 4 * s)], spellTrapZone: [zoneAt(0, 8 * s)], fieldZone: zoneAt(-11.5, 5 * s),
      mainDeck: zoneAt(-11.5 * s, 10 * s), extraDeck: zoneAt(11.5 * s, 10 * s), graveyard: zoneAt(-11.5 * s, 7 * s), banishedZone: zoneAt(-11.5 * s, 4 * s),
      hand: {
        getCardsRotation: () => new THREE.Vector3(0, 0, 0),
        getCardsTransforms: (n: number) => Array.from({ length: n }, (_, i) => ({ position: new THREE.Vector3((i - (n - 1) / 2) * 2.4, 11 * s, 6), scale: new THREE.Vector3(1, 1, 1) })),
      },
    };
  };
  const core = { camera, isMobileLayout: true, timeScale: 1, events: new EventBus<any>() };
  const fields = ["Ana", "Rui"].map((name) => ({ state: YGOPlayerState.IDLE, player: { name }, lp: 8000 }));
  const duel = {
    perspective, core, fields: [field(0), field(1)], events: new EventBus<any>(),
    client: { type: YGOClientType.PLAYER }, config: { gameMode: "DUEL" }, isGameActive: true,
    ygo: { getField: (p: number) => fields[p], options: {}, state: { turn: 1, turnPlayer: 0, turnPriority: 0, phase: "Main Phase 1" }, events: new EventBus<any>() },
  };
  return { duel, fit };
}

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.useRealTimers(); });

const plates = () => findAll(dom.container as never, (el: MiniElement) => el.className.startsWith("ygo-player-hud ygo-player-"));

describe("the plates follow the board (DU-32)", () => {
  it("sit over and under the hands on a phone, and move beside the board when it is turned", () => {
    const w = window as any;
    Object.assign(w, { innerWidth: 390, innerHeight: 664 });
    const { duel, fit } = duelOn(390, 664);
    root = createRoot(dom.container as never);
    act(() => root.render(<>
      <PlayerHUD duel={duel as never} player={0} visible />
      <PlayerHUD duel={duel as never} player={1} visible />
    </>));
    expect(plates().map((p) => p.className.match(/ygo-plate-(column|stack|line)/)?.[1])).toEqual(["stack", "stack"]);
    Object.assign(w, { innerWidth: 844, innerHeight: 390 });
    fit(844, 390);
    act(() => duel.core.events.dispatch("resize"));
    expect(plates().map((p) => p.className.match(/ygo-plate-(column|stack|line)/)?.[1])).toEqual(["column", "column"]);
  });
});
