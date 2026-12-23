/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { YGOClientType, YGODuelPhase } from "ygo-core";
import { YGOPerspective } from "../core/YGOPerspective";
import { EventBus } from "../scripts/event-bus";
import { YGOPhaseObject } from "./YGOPhaseObject";
import { YGOTurnPlayer } from "./YGOTurnPlayer";

/** The words on the phase medal, as drawn last (the canvas is a stub that keeps them). */
let words: string[] = [];
let draws = 0;
const ctx = {
  clearRect: () => { words = []; draws += 1; },
  createLinearGradient: () => ({ addColorStop: () => {} }),
  fillRect: () => {}, strokeRect: () => {},
  measureText: () => ({ width: 10 }),
  fillText: (text: string) => words.push(text),
};
const g = globalThis as any;
const hadDocument = g.document;
beforeAll(() => { g.document = { createElement: () => ({ getContext: () => ctx }) }; });
afterAll(() => { g.document = hadDocument; });

function duelAt(state: { turn: number; turnPlayer: number; turnPriority: number; phase: YGODuelPhase }, { seat = 0, client = YGOClientType.PLAYER, gameMode = "DUEL" } = {}) {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: seat, otherPlayerIndex: seat === 1 ? 0 : 1, playerPOV: Math.max(0, seat) });
  const parts = new THREE.Group();
  for (const name of ["player_turn", "player_turn_placeholder", "player_turn_hover"]) parts.add(Object.assign(new THREE.Mesh(), { name }));
  const events = new EventBus<any>();
  const ygoEvents = new EventBus<any>();
  const duel = {
    perspective, events, client: { type: client }, config: { gameMode },
    createCdnUrl: (p: string) => p,
    assets: { models: { get: () => ({ scene: parts }) }, getTexture: (name: string) => Object.assign(new THREE.Texture(), { name }) },
    core: { scene: new THREE.Scene(), renderer: { domElement: {} } },
    gameController: { getComponent: () => undefined },
    ygo: { state, events: ygoEvents, getField: (p: number) => ({ player: { name: ["Ana", "Rui"][p] } }) },
  } as any;
  return { duel, state, events, ygoEvents };
}
const priorityShown = (medal: YGOTurnPlayer) => (medal as any).turnMaterial.map.name as string;

describe("the turn and priority medals on the board", () => {
  it("come back to a running duel with the turn it is in, not turn 1", () => {
    const { duel } = duelAt({ turn: 3, turnPlayer: 1, turnPriority: 1, phase: YGODuelPhase.Main1 });
    new YGOPhaseObject(duel);
    expect(words).toEqual(["OPPONENT'S TURN", "Turn 3", "Main Phase 1"]);
    expect(priorityShown(new YGOTurnPlayer(duel))).toContain("turn_player_2");
  });

  it("a spectator who joins late reads the right player's name", () => {
    const { duel } = duelAt({ turn: 2, turnPlayer: 1, turnPriority: 1, phase: YGODuelPhase.Battle }, { seat: -1, client: YGOClientType.SPECTATOR });
    new YGOPhaseObject(duel);
    expect(words).toEqual(["RUI", "Turn 2", "Battle Phase"]);
  });

  it("somebody who watches a replay is not told it is their turn", () => {
    const { duel } = duelAt({ turn: 2, turnPlayer: 0, turnPriority: 0, phase: YGODuelPhase.Main1 }, { gameMode: "REPLAY" });
    new YGOPhaseObject(duel);
    expect(words[0]).toBe("ANA");
  });

  it("follow a board rebuilt without turn events, and draw nothing when nothing changed", () => {
    const { duel, state, events } = duelAt({ turn: 1, turnPlayer: 0, turnPriority: 0, phase: YGODuelPhase.Draw });
    new YGOPhaseObject(duel);
    const priority = new YGOTurnPlayer(duel);
    Object.assign(state, { turn: 4, turnPlayer: 1, turnPriority: 1, phase: YGODuelPhase.Main2 });
    events.dispatch("render-ui");
    expect(words).toEqual(["OPPONENT'S TURN", "Turn 4", "Main Phase 2"]);
    expect(priorityShown(priority)).toContain("turn_player_2");
    const before = draws;
    events.dispatch("render-ui");
    expect(draws).toBe(before);
  });

  it("a turn change shows the phase the duel is in, like the plates", () => {
    const { duel, state, ygoEvents } = duelAt({ turn: 1, turnPlayer: 0, turnPriority: 0, phase: YGODuelPhase.End });
    new YGOPhaseObject(duel);
    Object.assign(state, { turn: 2, turnPlayer: 1 });
    ygoEvents.dispatch("set-duel-turn", { turn: 2, turnPlayer: 1, turnPriority: 0 });
    expect(words).toEqual(["OPPONENT'S TURN", "Turn 2", "End Phase"]);
    state.phase = YGODuelPhase.Draw;
    ygoEvents.dispatch("set-duel-phase", { turn: 2, turnPlayer: 1, phase: YGODuelPhase.Draw });
    expect(words[2]).toBe("Draw Phase");
  });
});
vi.mock("../core/YGOPlayerCore", () => ({ globalUniforms: { time: { value: 0 } } }));
