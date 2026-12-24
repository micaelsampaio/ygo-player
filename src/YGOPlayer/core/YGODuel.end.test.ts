/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/**
 * A duel that ends while this board is still loading (a slow device): what the server sent meanwhile
 * waits, plays once the UI is up, and the result shows. Before, the first such move threw
 * ("reading 'exec'") and the end screen never came.
 */
import { describe, expect, it, vi } from "vitest";
import { YGODuelEvents } from "ygo-core";
import { YGODuel } from "./YGODuel";
import { YGOServerActions } from "./YGOServerActions";

const exec = (commandId: number, type: string, data: object = {}) => ({ type: "ygo:commands:exec", data: { command: { type, data, commandId, timestamp: 1 } } });

function loadingDuel({ options = { roomId: "r1" }, gameMode }: { options?: object; gameMode?: string } = {}) {
  const played: [string, boolean][] = [];
  let recovering = false;
  const duel: any = Object.create(YGODuel.prototype);
  Object.assign(duel, {
    config: { gameMode },
    started: false, boardBuilt: false, endShownByHost: false, endGameInfo: {}, isGameActive: true,
    actionManager: { actionsEnabled: true },
    events: { dispatch: vi.fn() },
    updateField: vi.fn(), requestRender: vi.fn(),
    commands: {
      isRecovering: () => recovering, startRecover: () => { recovering = true; }, endRecover: () => { recovering = false; },
      exec: (c: any) => { if (!duel.ygo) throw new TypeError("Cannot read properties of undefined (reading 'exec')"); played.push([c.command.type, recovering]); },
    },
  });
  const actions = new YGOServerActions(duel, { send: vi.fn(), onMessage: () => {}, onDisconnect: () => {} } as any);
  duel.serverActions = actions;
  const up = () => { duel.ygo = { options, state: { registerCardData: vi.fn() }, duelLog: { logs: [] }, peek: () => null }; };
  return { duel, actions, played, up };
}
const overlay = (duel: any) => duel.events.dispatch.mock.calls.filter(([, d]: any) => d?.type === "duel-endgame-overlay").map(([, d]: any) => d.data);

describe("a board that is still loading", () => {
  it("keeps the server's moves, plays them in order when it is up, and the defeat as usual", async () => {
    const { duel, actions, played, up } = loadingDuel();
    await actions.processServerCommand("server:exec", exec(1, "DuelPhaseCommand", { phase: "Draw" }));
    await actions.processServerCommand("server:exec", exec(2, "AdmitDefeatCommand", { player: 1 }));
    expect(played).toEqual([]);
    up();
    duel.startDuel();
    // At once (as the moves a duel is opened with), then the defeat on the open board: it brings the end screen.
    expect(played).toEqual([["Duel Phase", true], ["Admit Defeat", false]]);
    expect(duel.updateField).toHaveBeenCalled();
    duel.startDuel();
    expect(played).toHaveLength(2);
    await actions.processServerCommand("server:exec", exec(3, "DuelTurnCommand"));
    expect(played[2]).toEqual(["Duel Turn", false]);
  });

  it("the opening moves of a duel that waited for this board play as usual, not at once", async () => {
    const { duel, actions, played, up } = loadingDuel();
    up();
    duel.boardBuilt = true;
    await actions.processServerCommand("server:exec", exec(1, "StartHandCommand", { player: 0, numberOfCards: 5 }));
    duel.startDuel();
    expect(played).toEqual([["Start Hand", false]]);
  });

  it("shows the result of a duel that was over in the state it got", () => {
    const { duel, up } = loadingDuel();
    up();
    duel.ygo.duelLog.logs = [{ type: YGODuelEvents.LogType.AdmitDefeat, player: 1 }];
    duel.startDuel();
    expect(overlay(duel)).toEqual([{ loser: 1 }]);
    expect(duel.events.dispatch).toHaveBeenCalledWith("game-defeat", { player: 1 });
    expect(duel.isGameActive).toBe(false);
  });

  it("not in a replay", () => {
    const { duel, up } = loadingDuel({ gameMode: "REPLAY" });
    up();
    duel.ygo.duelLog.logs = [{ type: YGODuelEvents.LogType.AdmitDefeat, player: 1 }];
    duel.startDuel();
    expect(overlay(duel)).toEqual([]);
  });
});

describe("showEndGame / updateEndGame", () => {
  it("shows the result once and says so to the host; null is a duel without a winner", () => {
    const { duel } = loadingDuel();
    duel.showEndGame(null);
    duel.showEndGame(1);
    expect(overlay(duel)).toEqual([{ loser: null }]);
    expect(duel.events.dispatch.mock.calls.filter(([e]: any) => e === "game-defeat")).toEqual([["game-defeat", { player: -1 }]]);
  });

  it("adds what the host says and redraws", () => {
    const { duel } = loadingDuel();
    duel.updateEndGame({ score: "Match score: Ana 1, Rui 0" });
    duel.updateEndGame({ note: "Next game soon" });
    expect(duel.endGameInfo).toEqual({ score: "Match score: Ana 1, Rui 0", note: "Next game soon" });
    expect(duel.events.dispatch).toHaveBeenCalledWith("render-ui");
  });
});
