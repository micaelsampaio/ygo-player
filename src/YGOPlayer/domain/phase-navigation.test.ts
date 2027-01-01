import { describe, expect, it, vi } from "vitest";
import { YGOClientType, YGODuelPhase } from "ygo-core";
import { battleOfferedOnTurn1, canDriveTurn, endTurn, goToNextPhase, goToPhase, nextPhaseOf, phaseMenuWorks, phaseSteps } from "./phase-navigation";
import type { YGODuel } from "../core/YGODuel";

describe("phase navigation", () => {
  it("steps through each phase in between", () => {
    expect(phaseSteps(YGODuelPhase.Draw, YGODuelPhase.Main1, 2)).toEqual([YGODuelPhase.Standby, YGODuelPhase.Main1]);
  });

  it("skips the Battle Phase on turn 1 and when jumping past it", () => {
    expect(phaseSteps(YGODuelPhase.Main1, YGODuelPhase.End, 1)).toEqual([YGODuelPhase.End]);
    expect(phaseSteps(YGODuelPhase.Main1, YGODuelPhase.End, 3)).toEqual([YGODuelPhase.End]);
    expect(phaseSteps(YGODuelPhase.Main1, YGODuelPhase.Battle, 3)).toEqual([YGODuelPhase.Battle]);
  });

  it("refuses Main 1 → Main 2 without battling", () => {
    expect(phaseSteps(YGODuelPhase.Main1, YGODuelPhase.Main2, 3)).toBeNull();
  });

  it("next phase skips Battle and Main 2 on turn 1", () => {
    expect(nextPhaseOf(YGODuelPhase.Main1, 1)).toBe(YGODuelPhase.End);
    expect(nextPhaseOf(YGODuelPhase.Main1, 2)).toBe(YGODuelPhase.Battle);
    expect(nextPhaseOf(YGODuelPhase.End, 2)).toBeUndefined();
  });

  describe("a turn 1 the engine lets battle (a challenge)", () => {
    const duelOffered = (options: unknown, turn = 1) => {
      const gameActions = { goToPhaseAssisted: vi.fn(() => Promise.resolve()), setDuelPhase: vi.fn() };
      return { duel: { ygo: { state: { phase: YGODuelPhase.Main1, turn }, options: {} }, assistController: { options }, gameActions } as unknown as YGODuel, gameActions };
    };

    it("Next Phase goes to the Battle Phase, never past it to the End Phase", () => {
      const { duel, gameActions } = duelOffered({ available: true, pending: "idle", nextPhase: "Battle", options: {} });
      expect(battleOfferedOnTurn1(duel)).toBe(true);
      goToNextPhase(duel);
      expect(gameActions.goToPhaseAssisted).toHaveBeenCalledWith([YGODuelPhase.Battle]);
    });

    it("a normal first turn still goes to the End Phase", () => {
      for (const options of [null, { available: false }, { available: true, pending: "idle", nextPhase: "End", options: {} }]) {
        const { duel, gameActions } = duelOffered(options);
        expect(battleOfferedOnTurn1(duel)).toBe(false);
        goToNextPhase(duel);
        expect(gameActions.goToPhaseAssisted).toHaveBeenCalledWith([YGODuelPhase.End]);
      }
    });
  });

  describe("endTurn from the End Phase", () => {
    const duelAt = (endTurnAssisted: () => Promise<void> | null) => {
      const gameActions = { endTurnAssisted: vi.fn(endTurnAssisted), setDuelPhase: vi.fn(), nextDuelturn: vi.fn(), goToPhaseAssisted: vi.fn(() => null) };
      return { duel: { ygo: { state: { phase: YGODuelPhase.End, turn: 5 } }, gameActions } as unknown as YGODuel, gameActions };
    };

    it("Assisted Mode with the engine holding their End Phase window: passes it through the engine, no free-form turn flip", async () => {
      const { duel, gameActions } = duelAt(() => Promise.resolve());
      await endTurn(duel);
      expect(gameActions.endTurnAssisted).toHaveBeenCalledTimes(1);
      expect(gameActions.setDuelPhase).not.toHaveBeenCalled();
      expect(gameActions.nextDuelturn).not.toHaveBeenCalled();
    });

    it("otherwise flips the turn as before", async () => {
      const { duel, gameActions } = duelAt(() => null);
      await endTurn(duel);
      expect(gameActions.nextDuelturn).toHaveBeenCalledTimes(1);
      expect(gameActions.setDuelPhase).toHaveBeenLastCalledWith({ phase: YGODuelPhase.Draw });
    });
  });

  describe("one press ends one turn, the one it was made in", () => {
    /** A manual duel whose board shows what was sent after `delay` ms. */
    const manual = (delay: number) => {
      const state = { phase: YGODuelPhase.Main1 as YGODuelPhase, turn: 2 };
      const sent: string[] = [];
      const later = (name: string, show: () => void) => { sent.push(`${name} in turn ${state.turn}`); setTimeout(show, delay); };
      const gameActions = {
        endTurnAssisted: () => null,
        goToPhaseAssisted: () => null,
        setDuelPhase: ({ phase }: { phase: YGODuelPhase }) => later(phase, () => { state.phase = phase; }),
        nextDuelturn: () => later("turn", () => { state.turn++; }),
      };
      return { duel: { ygo: { state, options: {} }, gameActions } as unknown as YGODuel, state, sent };
    };

    it.each([[[0, 100]], [[0, 60, 120]], [[0, 10, 20]]])("presses after %j ms", async (times) => {
      vi.useFakeTimers();
      try {
        const { duel, state, sent } = manual(30);
        for (const at of times) setTimeout(() => void endTurn(duel), at);
        await vi.advanceTimersByTimeAsync(2000);
        expect(sent).toEqual(["End in turn 2", "turn in turn 2", "Draw in turn 2"]);
        expect(state.turn).toBe(3);
      } finally {
        vi.useRealTimers();
      }
    });

    it("a press in the next turn counts while the last one's answer is still to come", async () => {
      const state = { phase: YGODuelPhase.End as YGODuelPhase, turn: 2 };
      const endTurnAssisted = vi.fn(() => { state.turn++; return new Promise<void>(() => {}); });
      const duel = { ygo: { state, options: {} }, gameActions: { endTurnAssisted } } as unknown as YGODuel;
      void endTurn(duel);
      state.phase = YGODuelPhase.End;
      void endTurn(duel);
      expect(endTurnAssisted).toHaveBeenCalledTimes(2);
      expect(state.turn).toBe(4);
    });

    it("a late answer to the last turn's press leaves this turn's press on its way", async () => {
      const state = { phase: YGODuelPhase.End as YGODuelPhase, turn: 2 };
      const answers: (() => void)[] = [];
      const endTurnAssisted = vi.fn(() => new Promise<void>((resolve) => { answers.push(resolve); }));
      const duel = { ygo: { state, options: {} }, gameActions: { endTurnAssisted } } as unknown as YGODuel;
      const first = endTurn(duel);
      state.turn = 3;
      void endTurn(duel);
      answers[0]();
      await first;
      void endTurn(duel);
      expect(endTurnAssisted).toHaveBeenCalledTimes(2);
    });

    it("the rest of a jump isn't made in the next turn", async () => {
      vi.useFakeTimers();
      try {
        const { duel, state, sent } = manual(0);
        state.phase = YGODuelPhase.Draw;
        void goToPhase(duel, YGODuelPhase.Main1);
        await vi.advanceTimersByTimeAsync(60);
        state.turn++;
        await vi.advanceTimersByTimeAsync(1000);
        expect(sent).toEqual(["Standby in turn 2"]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("whose turn it is to end", () => {
    const at = (turnPlayer: number, options: object, { both = false, type = YGOClientType.PLAYER, gameMode = "EDITOR" } = {}) => ({
      client: { type }, config: { gameMode }, perspective: { playerIndex: 0 },
      fields: [{ settings: { controlCards: true } }, { settings: { controlCards: both } }],
      ygo: { state: { turnPlayer }, options: { controlOpponentCards: true, ...options } },
    }) as unknown as YGODuel;

    it.each<[string, object, { both?: boolean; type?: YGOClientType; gameMode?: string }, boolean, boolean]>([
      // The other side's turn: the keys, the phase menu.
      ["two people by hand", { roomId: "r" }, {}, false, false],
      ["two people, Assisted Mode", { roomId: "r", assistedMode: true }, {}, false, false],
      ["a room where both play both sides", { roomId: "r" }, { both: true }, true, true],
      ["against the bot", { roomId: "r", botDuel: true, assistedMode: true }, {}, false, true],
      ["solo", { roomId: "r", solo: true }, { both: true }, true, true],
      ["solo, Assisted Mode", { roomId: "r", solo: true, assistedMode: true }, { both: true }, false, true],
      ["a duel on this page alone", {}, {}, true, true],
      ["a replay", {}, { gameMode: "REPLAY" }, false, true],
      ["a watcher", { roomId: "r" }, { type: YGOClientType.SPECTATOR }, false, false],
    ])("%s", (_, options, how, keys, menu) => {
      expect([canDriveTurn(at(1, options, how)), phaseMenuWorks(at(1, options, how))]).toEqual([keys, menu]);
      if (how.type === undefined && how.gameMode === undefined) expect([canDriveTurn(at(0, options, how)), phaseMenuWorks(at(0, options, how))]).toEqual([true, true]);
    });
  });

  describe("endTurn from an earlier phase in Assisted Mode", () => {
    const duelFrom = (reachesEnd: boolean) => {
      const state = { phase: YGODuelPhase.Draw, turn: 1 };
      const gameActions = {
        endTurnAssisted: vi.fn(() => Promise.resolve()),
        setDuelPhase: vi.fn(),
        nextDuelturn: vi.fn(),
        goToPhaseAssisted: vi.fn(() => { if (reachesEnd) state.phase = YGODuelPhase.End; return Promise.resolve(); }),
      };
      return { duel: { ygo: { state }, gameActions } as unknown as YGODuel, gameActions };
    };

    it("walks to the End Phase through the engine, then passes its window: the turn ends in one go", async () => {
      const { duel, gameActions } = duelFrom(true);
      await endTurn(duel);
      expect(gameActions.goToPhaseAssisted).toHaveBeenCalledWith([YGODuelPhase.Standby, YGODuelPhase.Main1, YGODuelPhase.End]);
      expect(gameActions.endTurnAssisted).toHaveBeenCalledTimes(1);
      expect(gameActions.nextDuelturn).not.toHaveBeenCalled();
    });

    it("stays where the walk stopped (a window to respond to)", async () => {
      const { duel, gameActions } = duelFrom(false);
      await endTurn(duel);
      expect(gameActions.endTurnAssisted).not.toHaveBeenCalled();
      expect(gameActions.nextDuelturn).not.toHaveBeenCalled();
    });
  });
});
