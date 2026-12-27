/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** An undo or a jump that names a move this page lacks (it failed here), with the messages a real YGOGameServer sends. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOClientType, YGOGameServer } from "ygo-core";

vi.mock("../../../duel-events", async () => {
  const { YGOCommandHandler } = await import("../YGOCommandHandler");
  class LogHandler extends YGOCommandHandler {
    constructor(private props: any) { super(props.event.type === "Admit Defeat" ? "admit_defeat_command" : props.event.type); }
    start() { setTimeout(() => this.props.onCompleted(), 300); }
    finish() { }
  }
  return { getDuelEventHandler: () => LogHandler };
});

import { EventBus } from "../../../scripts/event-bus";
import { LocalYGOPlayerClient } from "../../../network/local-server/local-client";
import { LocalYGOPlayerServer } from "../../../network/local-server/local-server";
import { YGODuel } from "../../YGODuel";
import { YGOPerspective } from "../../YGOPerspective";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { RESUME_TIMEOUT_MS, YGOServerActions } from "../../YGOServerActions";
import { board, room, same, type Room } from "./real-server-room.test-helper";
import { YGOCommandsController } from "./YGOCommandsController";

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => { }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const undo = (r: Room) => r.send("previous", {});
const told = (r: Room) => r.duel.onBoardDesync.mock.calls.length;

/** Two draws, and a summon that fails on this page and not on the server. */
async function summonFailed(options?: Parameters<typeof room>[0], how: "throws" | "refuses" = "refuses") {
  const r = await room(options);
  r.draw(); r.draw();
  await r.settle();
  r.failLive("NormalSummonCommand", how);
  r.summon(1);
  return r;
}

describe("the server moves to a move that failed on this page", () => {
  const steps: [string, (r: Room) => void][] = [
    ["an undo of it", undo],
    ["an undo of the move after it, then of it", (r) => { r.draw(); undo(r); undo(r); }],
    ["a jump to it", (r) => { const { commandId } = r.core.peek(); r.draw(); r.send("goto_command", { commandId }); }],
    ["a redo from it", (r) => { r.draw(); undo(r); r.send("next", {}); }],
    ["a play step from it", (r) => { r.draw(); undo(r); r.send("play", {}); }],
  ];
  it.each(steps.flatMap(([name, go]) => (["throws", "refuses"] as const).flatMap((how) => [true, false].map((late) => [name, how, late ? "after its turn" : "while it waits", go] as const))))(
    "%s (%s, %s): the page asks once and ends on the server's board", async (_, how, when, go) => {
      const r = await summonFailed({}, how);
      if (when === "after its turn") await r.settle();
      go(r);
      await r.settle();
      same(r);
      expect(r.asked).toHaveLength(2); // the page load, and this
      expect(told(r)).toBe(0);
      r.draw(); r.summon(2);
      await r.settle();
      same(r);
      expect(r.duel.commands.isBusy()).toBe(false);
    });

  it("the board does not move until the answer comes", async () => {
    const r = await summonFailed({ answer: false });
    await r.settle();
    const before = board(r.duel.ygo);
    undo(r);
    await vi.advanceTimersByTimeAsync(1000);
    expect(board(r.duel.ygo)).toEqual(before);
    r.late[0]();
    await r.settle();
    same(r);
  });

  it("undo pressed twice quickly, both of moves that failed: one question", async () => {
    const r = await summonFailed({ answer: false });
    r.failLive("NormalSummonCommand", "refuses");
    r.summon(2);
    r.failLive("NormalSummonCommand", "refuses");
    r.summon(3);
    await r.settle();
    undo(r);
    await vi.advanceTimersByTimeAsync(200);
    undo(r);
    await vi.advanceTimersByTimeAsync(200);
    expect(r.late).toHaveLength(1);
    r.late[0]();
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBe(0);
  });

  it("an open choice: what is open closes as at every undo, and the options are asked for again after the answer", async () => {
    const r = await summonFailed({ answer: false });
    await r.settle();
    const refresh = vi.fn();
    r.duel.clearActions.mockClear();
    undo(r);
    expect(r.duel.clearActions).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    r.duel.events.on("assist-refresh", refresh);
    r.late[0]();
    await r.settle();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("no answer: the notice", async () => {
    const r = await summonFailed({ answer: false });
    undo(r);
    await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS + 100);
    expect(told(r)).toBe(1);
  });

  it("hidden cards stay hidden", async () => {
    const r = await summonFailed({ hiddenInfo: true });
    undo(r); r.draw();
    await r.settle();
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBe(0);
    const theirs = r.duel.ygo.state.fields[0], server = r.core.state.fields[0], shown = new Set([server.hand.at(0).id]);
    expect(theirs.hand).toHaveLength(server.hand.length);
    expect(theirs.mainDeck.every((c: any) => c.id === 0)).toBe(true);
    for (const { id, name } of server.hand.slice(1)) {
      if (shown.has(id)) continue; // the summoned one had been seen
      expect(r.seen.some((m) => m.includes(`"${name}"`))).toBe(false);
      expect(r.duel.ygo.state.getCardData(id)).toBeNull();
    }
  });

  it("a spectator's page asks too, and gets the board", async () => {
    const r = await summonFailed({ spectator: true });
    undo(r);
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2);
  });
});

describe("how often it asks", () => {
  it("a page on which the move always fails: once, then the notice, however many undos come", async () => {
    const r = await room();
    const build = r.duel.buildYGO, spoil = () => r.failLive("NormalSummonCommand", "refuses", true);
    r.duel.buildYGO = (...args: any[]) => { build.apply(r.duel, args); spoil(); };
    spoil();
    for (let i = 0; i < 30; i++) {
      r.draw(); r.summon(1); undo(r); r.summon(1); r.draw(); undo(r); undo(r);
      if (i % 2) await r.settle();
    }
    await r.settle();
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBeGreaterThan(0);
  });

  it("a move that the answer does not hold either: once for it, then the notice", async () => {
    const r = await room();
    r.draw();
    await r.settle();
    for (let i = 0; i < 10; i++) { r.receive("previous", { commandId: 99 }); await r.settle(); same(r); }
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBe(9);
    // Another one is another question.
    r.receive("goto_command", { commandId: 98 });
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(3);
  });
});

describe("ids that are no missing move", () => {
  const quiet = (r: Room) => { same(r); expect(r.asked).toHaveLength(1); expect(told(r)).toBe(0); };

  it("-1, the start of the duel: a redo and a play step from there", async () => {
    for (const step of ["next", "play"]) {
      const r = await room();
      r.send("goto_command", { commandId: r.core.commands.at(0).commandId });
      undo(r);
      expect(r.core.peek()).toBeNull();
      r.send(step, {});
      expect(r.seen.at(-1)).toContain(`"commandId":-1`);
      await r.settle();
      quiet(r);
    }
  });

  it("a move that still waits behind an animation", async () => {
    const r = await room();
    r.draw(); r.draw(); r.draw(); r.draw();
    expect(r.duel.commands.waiting).toBeGreaterThan(1);
    undo(r); undo(r);
    await r.settle();
    quiet(r);
  });

  it("moves undone and cut off by a new one", async () => {
    const r = await room();
    r.draw(); r.draw(); r.draw(); undo(r); undo(r); r.summon(1); undo(r); r.draw(); undo(r); undo(r); r.send("next", {});
    await r.settle();
    quiet(r);
  });

  it("a move held while the line is back and not yet answered: nothing is asked, and the board is right or the player is told", async () => {
    const r = await room();
    r.draw();
    await r.settle();
    let answer: (v: object) => void = () => { };
    r.duel.assist = { onReconnect: () => () => { }, resume: () => new Promise((done) => { answer = done; }) };
    r.duel.serverActions.onConnectionDropped();
    const resumed = r.duel.serverActions.resumeAfterReconnect();
    r.draw(); undo(r); r.draw();
    await vi.advanceTimersByTimeAsync(100);
    answer({ success: true, commands: [] });
    await resumed;
    await r.settle();
    expect(r.asked).toHaveLength(1);
    if (!told(r)) same(r);
  });

  it("an undo without an id, from an older server: the last move", async () => {
    const r = await room();
    r.draw(); r.draw();
    await r.settle();
    const { commandId } = r.duel.ygo.peek();
    r.receive("previous", {});
    await r.settle();
    expect(r.duel.ygo.peek().commandId).toBe(commandId - 1);
    expect(r.asked).toHaveLength(1);
  });

  it("an undo of the duel before a rematch, arriving late: the new duel's board stays", async () => {
    const r = await room();
    r.draw();
    await r.settle();
    r.receive("previous", { commandId: 57 });
    await r.settle();
    same(r);
    expect(told(r)).toBe(0);
  });
});

describe("a duel on this device (its own server in the page)", () => {
  const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
  const players = () => [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));

  async function local(gameMode: string, commands?: any[]) {
    const client: any = new LocalYGOPlayerClient("p0", YGOClientType.PLAYER);
    const { game } = new LocalYGOPlayerServer(client, { players: players(), commands, options: { shuffleDecks: false } } as any) as { game: YGOGameServer };
    const duel: any = Object.create(YGODuel.prototype), asked = vi.fn();
    Object.assign(duel, {
      started: true, boardBuilt: true, isGameActive: true, actionManager: { clearAction() { } }, perspective: new YGOPerspective(), client,
      config: { gameMode, options: {}, actions: { fetchCardsById: async (ids: number[]) => ids.map(card) } },
      updateField: vi.fn(), requestRender: vi.fn(), clearActions: vi.fn(), preloadOpeningHand() { }, onBoardDesync: vi.fn(), passPriority: vi.fn(),
      events: new EventBus(), loadingTask: { completeTask: vi.fn() }, tasks: { startTask() { }, completeTask() { } }, logger: new YGOPlayerLogger(vi.fn()),
    });
    const send = client.send.bind(client);
    client.send = (event: string, data: unknown) => { if (event === "server:game-state") asked(); send(event, data); };
    duel.commands = new YGOCommandsController(duel);
    duel.serverActions = new YGOServerActions(duel, client);
    duel.serverActions.controls.play = () => { };
    client.send("server:game-state");
    await vi.advanceTimersByTimeAsync(10);
    client.send("client:ready");
    const settle = async () => { for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(500); };
    await settle();
    const send2 = (type: string, data: object) => client.send("server:exec", { type: `ygo:commands:${type}`, data });
    const exec = (type: string, data: object) => send2("exec", { command: { type, data } });
    return { duel, core: game.ygo as any, asked, settle, send: send2, draw: () => exec("DrawFromDeckCommand", { player: 0, numberOfCards: 1 }) };
  }

  it.each(["EDITOR", "DUEL"])("%s: the message is answered there, and the undone move stays undone", async (gameMode) => {
    const r = await local(gameMode);
    r.draw(); r.draw();
    await r.settle();
    const exec = r.duel.ygo.exec;
    r.duel.ygo.exec = (command: any) => ({ command, success: false });
    r.draw();
    await r.settle();
    r.duel.ygo.exec = exec;
    r.send("previous", {});
    await r.settle();
    expect(board(r.duel.ygo)).toEqual(board(r.core));
    expect(r.asked).toHaveBeenCalledTimes(2);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
    r.draw(); r.send("previous", {}); r.draw();
    await r.settle();
    expect(board(r.duel.ygo)).toEqual(board(r.core));
  });

  it("a replay: steps through its own moves ask nothing, and a missing one is answered", async () => {
    const saved = [{ type: "StartHandCommand", data: { player: 0, numberOfCards: 5 } }, ...Array.from({ length: 6 }, () => ({ type: "DrawFromDeckCommand", data: { player: 0, numberOfCards: 1 } }))];
    const r = await local("REPLAY", saved);
    const same = () => expect(board(r.duel.ygo)).toEqual(board(r.core));
    for (const [step, data] of [["next", {}], ["next", {}], ["play", {}], ["previous", {}], ["goto_command", { commandId: 4 }], ["previous", {}], ["goto_command", { commandId: 1 }]] as const) { r.send(step, data); await r.settle(); same(); }
    expect(r.asked).toHaveBeenCalledTimes(1);
    const { commands } = r.duel.ygo, find = commands.indexOfById.bind(commands);
    commands.indexOfById = (id: number) => (id === 5 ? -1 : find(id));
    r.send("goto_command", { commandId: 5 });
    await r.settle();
    same();
    expect(r.asked).toHaveBeenCalledTimes(2);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
  });
});
