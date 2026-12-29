import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { YGODuelPhase } from "ygo-core";
import type { YGODuel } from "../core/YGODuel";
import { ActionAttackSelection } from "./ActionAttackSelection";
import { BattlePhaseController } from "./BattlePhaseController";

vi.mock("../game/BattlePhaseButton", () => ({
  BattlePhaseButton: class {
    gameObject = { position: { copy: vi.fn() } };
    show = vi.fn();
    hide = vi.fn();
  },
}));

// Safari before 18.4, Chrome before 122 and Firefox before 131 have no helper methods on iterators.
const iterator = Object.getPrototypeOf(Object.getPrototypeOf(new Map().values()));
const helpers = ["forEach", "map", "filter", "some", "every", "find", "reduce", "toArray", "take", "drop", "flatMap"];
let removed: Array<[string, PropertyDescriptor]> = [];

beforeEach(() => {
  removed = helpers.flatMap((name) => {
    const own = Object.getOwnPropertyDescriptor(iterator, name);
    return own ? [[name, own] as [string, PropertyDescriptor]] : [];
  });
  for (const [name] of removed) delete iterator[name];
});
afterEach(() => {
  for (const [name, own] of removed) Object.defineProperty(iterator, name, own);
});

function board() {
  const handlers: Record<string, (data?: unknown) => void> = {};
  const events = { on: (name: string, cb: (data?: unknown) => void) => { handlers[name] = cb; }, dispatch: vi.fn() };
  const zone = (name: string, player: number, zoneIndex: number) => ({
    zone: name,
    zoneData: { player, zoneIndex },
    position: new THREE.Vector3(),
    rotation: new THREE.Euler(),
    hasCard: () => false,
  });
  const field = (player: number) => ({
    playerIndex: player,
    monsterZone: [1, 2, 3, 4, 5].map((i) => zone(`M${player ? 2 : ""}-${i}`, player, i)),
    extraMonsterZone: [zone("EMZ-1", player, 1), zone("EMZ-2", player, 2)],
    hand: { gameHandZone: { gameObject: new THREE.Group() } },
  });
  const duel = {
    core: { scene: new THREE.Scene() },
    fields: [field(0), field(1)],
    ygo: { events, state: { turnPlayer: 0 } },
    events,
    perspective: { isPlayerPOV: () => true },
    gameActions: { attacksThroughEngineOnly: () => false },
  } as unknown as YGODuel;
  return { duel, handlers };
}

it("builds the attack targets, all hidden, without iterator helpers", () => {
  const { duel } = board();
  const attack = new ActionAttackSelection(duel);
  expect(() => attack.create()).not.toThrow();
  const zones = [...(attack as unknown as { selectionZones: Map<string, { cardSelection: THREE.Mesh }> }).selectionZones.values()];
  expect(zones).toHaveLength(16);
  expect(zones.every((z) => !z.cardSelection.visible)).toBe(true);
});

it("builds, shows and hides the attack buttons without iterator helpers", () => {
  const { duel, handlers } = board();
  const controller = new BattlePhaseController("battle", duel);
  const buttons = [...(controller as unknown as { attackButtons: Map<string, { hide: ReturnType<typeof vi.fn> }> }).attackButtons.values()];
  expect(buttons).toHaveLength(14);
  const hidden = () => buttons[0].hide.mock.calls.length;
  expect(hidden()).toBe(1);
  handlers["set-duel-phase"]({ phase: YGODuelPhase.Battle });
  handlers["enable-game-actions"]();
  expect(hidden()).toBe(2);
  handlers["set-duel-phase"]({ phase: YGODuelPhase.Main2 });
  expect(hidden()).toBe(3);
});
