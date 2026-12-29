/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** "Skip to now": what waits is caught up at once, and the board ends where the animations would have left it. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JSONCommand, YGOCore, YGOPlayerRemoteActions } from "ygo-core";

const h = vi.hoisted(() => ({ handlers: [] as any[] }));
vi.mock("../../../duel-events", async () => {
  const { YGOCommandHandler } = await import("../YGOCommandHandler");
  class LogHandler extends YGOCommandHandler {
    constructor(public props: any) { super(props.event.type === "Admit Defeat" ? "admit_defeat_command" : "log"); h.handlers.push(this); }
    start = vi.fn(() => { this.props.startTask({ log: this.props.event.id }); });
    finish = vi.fn();
  }
  return { getDuelEventHandler: () => LogHandler };
});

import { YGODuel } from "../../YGODuel";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { YGODuelScene } from "../../YGODuelScene";
import { Exec } from "./exec";
import { inRecover } from "./recover";
import { YGOCommandsController } from "./YGOCommandsController";

const command = (id: number, type = "DuelPhaseCommand") => {
  const c = new JSONCommand({ type, data: type === "AdmitDefeatCommand" ? { player: 1 } : { phase: "Draw" } } as any);
  c.commandId = id;
  return c;
};

function setup() {
  const duel: any = Object.create(YGODuel.prototype);
  const executed: number[] = [];
  Object.assign(duel, {
    ygo: {
      options: {}, state: { turnPriority: 0 }, peek: () => undefined, hasNextCommand: vi.fn(() => false),
      exec: vi.fn((c: any) => {
        executed.push(c.commandId);
        if (!duel.commands.isRecovering()) duel.commands.processYGOLog({ type: c.type, id: c.commandId });
      }),
    },
    perspective: { playerIndex: 0 }, serverActions: { controls: { play: vi.fn() }, refreshDuel: vi.fn() },
    // The board drawn: where the duel stood at each redraw.
    updateField: vi.fn(() => executed.length),
    events: { dispatch: vi.fn() }, tasks: { startTask: vi.fn(), completeTask: vi.fn() },
    soundController: { playSound: vi.fn() }, logger: new YGOPlayerLogger(vi.fn()),
  });
  duel.commands = new YGOCommandsController(duel);
  const arrive = (...cs: any[]) => cs.forEach((c) => duel.commands.exec(new Exec(duel, c)));
  const dispatched = (name: string) => duel.events.dispatch.mock.calls.filter(([n]: any) => n === name).length;
  return { duel, commands: duel.commands as YGOCommandsController, executed, arrive, dispatched };
}

beforeEach(() => { vi.useFakeTimers(); h.handlers = []; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("skipToNow", () => {
  it("plays everything that waits, once and in order, and gives the board back at once", () => {
    const t = setup();
    t.duel.ygo.hasNextCommand.mockReturnValue(true);
    t.arrive(...[1, 2, 3, 4, 5].map((id) => command(id)));
    vi.advanceTimersByTime(10);
    expect(t.executed).toEqual([1]);
    expect(t.commands.waiting).toBe(4);
    t.commands.skipToNow();
    expect(t.executed).toEqual([1, 2, 3, 4, 5]);
    expect(t.commands.waiting).toBe(0);
    expect(t.commands.isBusy()).toBe(false);
    expect(t.duel.updateField).toHaveLastReturnedWith(5);
    expect(t.dispatched("enable-game-actions")).toBe(1);
    expect(h.handlers).toHaveLength(1);
    expect(h.handlers[0].finish).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(t.executed).toHaveLength(5);
    expect(t.duel.serverActions.controls.play).not.toHaveBeenCalled();
  });

  it("a second click, or one with nothing waiting, does nothing", () => {
    const t = setup();
    t.commands.skipToNow();
    expect(t.duel.updateField).not.toHaveBeenCalled();
    t.arrive(command(1), command(2));
    t.commands.skipToNow();
    t.commands.skipToNow();
    expect(t.executed).toEqual([1, 2]);
    expect(t.duel.updateField).toHaveBeenCalledTimes(1);
  });

  it("a move that comes right after it plays as usual, and no late end of the cut animation ends it", () => {
    const t = setup();
    t.arrive(command(1), command(2));
    vi.advanceTimersByTime(10);
    t.commands.skipToNow();
    t.arrive(command(3));
    vi.advanceTimersByTime(10);
    expect(t.executed).toEqual([1, 2, 3]);
    expect(h.handlers[1].start).toHaveBeenCalledTimes(1);
    h.handlers[0].props.onCompleted();
    vi.advanceTimersByTime(10);
    expect(t.commands.isAnimating()).toBe(true);
    h.handlers[1].props.onCompleted();
    vi.advanceTimersByTime(10);
    expect(t.commands.isBusy()).toBe(false);
  });

  it("play steps that wait end where the server is", () => {
    const t = setup();
    let at = 6;
    Object.assign(t.duel.ygo, {
      commands: { indexOfById: () => 0 }, peek: () => ({ commandId: at }), goToCommand: vi.fn((id: number) => { at = id; }),
      redo: vi.fn(() => { ++at; if (!t.commands.isRecovering()) t.duel.commands.processYGOLog({ type: "x", id: at }); }),
    });
    for (let id = 6; id < 15; id++) t.commands.play({ commandId: id });
    expect(at).toBe(7);
    t.commands.skipToNow();
    expect(at).toBe(15);
    expect(t.commands.isBusy()).toBe(false);
  });

  it("a move that fails among them is told once, and the moves after it still count", () => {
    vi.spyOn(console, "error").mockImplementation(() => { });
    const t = setup();
    const exec = t.duel.ygo.exec.getMockImplementation();
    t.duel.ygo.exec.mockImplementation((c: any) => { if (c.commandId === 3) throw new Error("card not found"); exec(c); });
    t.arrive(command(1), command(2), command(3), command(4));
    t.commands.skipToNow();
    expect(t.executed).toEqual([1, 2, 4]);
    expect(t.duel.serverActions.refreshDuel).toHaveBeenCalledTimes(1);
    t.arrive(command(5), command(6));
    t.commands.skipToNow();
    expect(t.executed).toEqual([1, 2, 4, 5, 6]);
    expect(t.duel.serverActions.refreshDuel).toHaveBeenCalledTimes(1);
  });

  it("a defeat still plays as usual: it brings the result", () => {
    const t = setup();
    t.arrive(command(1), command(2), command(3, "AdmitDefeatCommand"));
    vi.advanceTimersByTime(10);
    t.commands.skipToNow();
    vi.advanceTimersByTime(10);
    expect(t.executed).toEqual([1, 2, 3]);
    expect(h.handlers.at(-1)!.name).toBe("admit_defeat_command");
    expect(h.handlers.at(-1)!.start).toHaveBeenCalledTimes(1);
    t.commands.skipToNow();
    expect(h.handlers.at(-1)!.finish).not.toHaveBeenCalled();
  });

  it("ends the animation that runs with all it starts, without a sound", () => {
    const t = setup();
    t.arrive(command(1), command(2));
    vi.advanceTimersByTime(10);
    const { startTask, playSound } = h.handlers[0].props;
    playSound({ key: "before" });
    const ended: string[] = [];
    // A card that moves, then activates: the end of the move starts the activation.
    t.duel.tasks.completeTask.mockImplementation((task: any) => {
      ended.push(task.name ?? "move");
      playSound({ key: "late" });
      if (!task.name) startTask({ name: "activation" });
    });
    t.commands.skipToNow();
    expect(ended).toEqual(["move", "activation"]);
    expect(t.duel.soundController.playSound.mock.calls).toEqual([[{ key: "before" }]]);
  });
});

describe("a skipped move the core refuses", () => {
  function skipped(type: string, data: object) {
    vi.spyOn(console, "error").mockImplementation(() => { });
    const t = setup();
    const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
    const mainDeck = Array.from({ length: 10 }, (_, i) => card(i + 1));
    const ygo = new YGOCore({ players: [0, 1].map((p) => ({ name: `p${p}`, mainDeck, extraDeck: [] })), options: { shuffleDecks: false } } as any);
    ygo.start();
    t.duel.ygo = ygo;
    const results: boolean[] = [];
    const exec = ygo.exec.bind(ygo);
    ygo.exec = (c) => {
      const r = exec(c);
      results.push(r.success);
      // The first one animates, the others wait behind it.
      if (!t.commands.isRecovering()) t.commands.processYGOLog({ type: c.type } as any);
      return r;
    };
    [["DrawFromDeckCommand", { player: 0, numberOfCards: 1 }], [type, data], ["DrawFromDeckCommand", { player: 0, numberOfCards: 1 }]]
      .forEach(([type, data], i) => { const c = new JSONCommand({ type, data } as any); c.commandId = 50 + i; t.arrive(c); });
    expect(t.commands.waiting).toBe(2);
    t.commands.skipToNow();
    expect(results).toEqual([true, false, true]);
    expect(ygo.state.fields[0].hand).toHaveLength(7);
    return t.duel.serverActions.refreshDuel.mock.calls.length;
  }

  it.each([
    ["ActivateCardCommand", { player: 0, id: 99, zone: "M-1" }],
    ["BanishCommand", { player: 0, id: 99, originZone: "M-1" }],
    ["ChangeCardPositionCommand", { player: 0, id: 99, originZone: "M-1", position: "faceup-defense" }],
    ["TargetCommand", { player: 0, id: 99, originZone: "M-1" }],
    ["DrawFromDeckCommand", { player: 0, numberOfCards: 9 }],
    ["DestroyAllCardsOnFieldCommand", { player: 0 }],
    ["PlayerStateCommand", { player: 0, prevState: "view-deck", state: "thinking" }],
  ])("%s: the server is asked for the duel", (type, data) => { expect(skipped(type, data)).toBe(1); });

  it("not when the board is where the move leads anyway", () => {
    expect(skipped("PlayerPriorityCommand", { player: 0 })).toBe(0);
    expect(skipped("PlayerStateCommand", { player: 0, state: "idle" })).toBe(0);
  });
});

describe("YGODuel.skipToNow", () => {
  it("holding OK passes once, for where the duel stands, not for each priority that went by", () => {
    const t = setup();
    const on: Record<string, any> = {};
    t.duel.ygo.events = { on: (name: string, cb: any) => { on[name] = cb; } };
    t.duel.bindCoreEvents();
    t.duel.continuousAccept = true;
    t.duel.passPriority = vi.fn();
    const exec = t.duel.ygo.exec.getMockImplementation();
    t.duel.ygo.exec.mockImplementation((c: any) => { exec(c); on["set-duel-turn-priority"](); });
    t.arrive(command(1));
    expect(t.duel.passPriority).toHaveBeenCalledTimes(1);
    t.arrive(command(2), command(3), command(4));
    t.duel.skipToNow();
    expect(t.duel.passPriority).toHaveBeenCalledTimes(2);
    t.duel.skipToNow();
    expect(t.duel.passPriority).toHaveBeenCalledTimes(2);
  });
});

it("a load, an undo or a jump passes once at its end too, and only when priority is with this player then", () => {
  const t = setup();
  const on: Record<string, any> = {};
  t.duel.ygo.events = { on: (name: string, cb: any) => { on[name] = cb; } };
  t.duel.bindCoreEvents();
  t.duel.continuousAccept = true;
  t.duel.passPriority = vi.fn();
  const mine = t.duel.ygo.state.turnPriority;
  const goesBy = (...priorities: number[]) => inRecover(t.duel, () => priorities.forEach((p) => { t.duel.ygo.state.turnPriority = p; on["set-duel-turn-priority"](); }));
  goesBy(mine, 1 - mine, mine, 1 - mine);
  expect(t.duel.passPriority).not.toHaveBeenCalled();
  goesBy(mine, 1 - mine, mine);
  expect(t.duel.passPriority).toHaveBeenCalledTimes(1);
  goesBy();
  expect(t.duel.passPriority).toHaveBeenCalledTimes(1);
});

describe("the opponent's \"Keep going\" sign after a skip", () => {
  const { OK, ContinuousOK, CancelContinuousOK, RevealExtraDeck } = YGOPlayerRemoteActions;
  function signs() {
    const scene: any = Object.create(YGODuelScene.prototype);
    Object.assign(scene, {
      duel: { commands: { isRecovering: () => true }, perspective: { isPlayerPOV: (p: number) => p === 0 } },
      persistentActionSprite: new Map(), processPlayerAction: vi.fn(({ player }: any) => scene.persistentActionSprite.set(player, { visible: true })),
    });
    const on = (action: YGOPlayerRemoteActions, player = 1) => { scene.onRemoteAction({ player, action }); return !!scene.persistentActionSprite.get(player)?.visible; };
    return { scene, on };
  }

  it("is there when it was turned on, and gone when it was turned off", () => {
    const { on } = signs();
    expect(on(ContinuousOK)).toBe(true);
    expect(on(RevealExtraDeck)).toBe(true);
    expect(on(CancelContinuousOK)).toBe(false);
  });

  it("goes with their next action, as in play, and nothing else pops up", () => {
    const { scene, on } = signs();
    expect(on(OK)).toBe(false);
    expect(on(ContinuousOK)).toBe(true);
    expect(on(OK)).toBe(false);
    on(ContinuousOK, 0);
    expect(scene.processPlayerAction).toHaveBeenCalledTimes(1);
  });
});
