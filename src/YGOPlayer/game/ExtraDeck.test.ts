import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { YGODuel } from "../core/YGODuel";
import { ExtraDeck } from "./ExtraDeck";

function fakeDuel({ autoChangePlayer = false } = {}) {
  const scene = new THREE.Scene();
  const setAction = vi.fn();
  const clearAction = vi.fn();
  const dispatch = vi.fn();
  const setActivePlayer = vi.fn();
  const duel = {
    core: { scene },
    assets: { getTexture: () => new THREE.Texture() },
    perspective: { isPlayerPOV: (player: number) => player === 0, isPlayer: (player: number) => player === 0 },
    gameController: { getComponent: () => ({ registerElement: vi.fn() }) },
    actionManager: { setAction, clearAction },
    events: { dispatch },
    config: { autoChangePlayer },
    setActivePlayer,
  } as unknown as YGODuel;
  return { duel, setAction, clearAction, dispatch, setActivePlayer };
}
const newExtraDeck = (duel: YGODuel, player = 0) =>
  new ExtraDeck({ duel, player, zone: player === 0 ? "ED" : "ED2", backCardPath: "back.png", position: new THREE.Vector3(8, -6, 0) });

describe("ExtraDeck: left click opens, right click the menu (item 37)", () => {
  it("a left click opens its list at once (the menu's View Extra Deck), no menu in between", () => {
    for (const player of [0, 1]) {
      const { duel, setAction, clearAction, dispatch } = fakeDuel();
      const ed = newExtraDeck(duel, player);
      ed.onMouseClick({} as MouseEvent);
      expect(setAction).not.toHaveBeenCalled();
      expect(clearAction).toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledWith("set-ui-menu", { group: "game-overlay", type: "extra-deck", data: { player, extraDeck: ed } });
    }
  });

  it("a right click opens the menu (View / Reveal / Banish FD / FU Random), switching the active player when configured to", () => {
    const { duel, setAction, dispatch, setActivePlayer } = fakeDuel({ autoChangePlayer: true });
    const ed = newExtraDeck(duel, 1);
    ed.onMouseContextMenu({} as MouseEvent);
    expect(setActivePlayer).toHaveBeenCalledWith(1);
    const action = setAction.mock.calls[0][0];
    expect(action.eventType).toBe("extra-deck-pile-menu");
    expect(action.eventData).toEqual({ duel, player: 1, extraDeck: ed });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does nothing while the player can't control it", () => {
    const { duel, setAction, dispatch } = fakeDuel();
    const ed = newExtraDeck(duel);
    ed.canInteract = false;
    ed.onMouseClick({} as MouseEvent);
    ed.onMouseContextMenu({} as MouseEvent);
    expect(setAction).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
