/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** A page opened (or loaded again) after timeline moves, with the state a real YGOGameServer sends: it shows the server's board. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOClientType, YGOCore, YGOGameServer } from "ygo-core";
import { LocalYGOPlayerClient } from "../../../network/local-server/local-client";
import { LocalYGOPlayerServer } from "../../../network/local-server/local-server";
import { YGODuel } from "../../YGODuel";
import { YGOPerspective } from "../../YGOPerspective";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { YGOServerActions } from "../../YGOServerActions";
import { YGOCommandsController } from "./YGOCommandsController";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
const ROOMS = { open: {}, "bot duel": { hiddenInfo: true, botDuel: true, assistedMode: true } };
type RoomKind = keyof typeof ROOMS;

/** A page's duel without its screen; what it asks goes to `send`. */
function pageOf(send: (event: string, data?: unknown) => void, gameMode = "DUEL"): any {
  const duel: any = Object.create(YGODuel.prototype);
  Object.assign(duel, {
    started: true, boardBuilt: true, perspective: new YGOPerspective(),
    client: { username: "p0", type: YGOClientType.PLAYER, send, onMessage() { }, onDisconnect() { } },
    config: { gameMode, options: {}, actions: { fetchCardsById: async (ids: number[]) => ids.map(card) } },
    updateField() { }, requestRender() { }, clearActions() { }, preloadOpeningHand() { }, bindGameActionEvents() { }, passPriority() { }, onBoardDesync: vi.fn(),
    loadingTask: { completeTask() { } }, events: { dispatch: vi.fn(), on() { } }, logger: new YGOPlayerLogger(vi.fn()),
  });
  duel.commands = new YGOCommandsController(duel);
  duel.serverActions = new YGOServerActions(duel, duel.client);
  return duel;
}

function room(kind: RoomKind, { started = true } = {}) {
  let receive: (event: string, data: any) => void = () => { };
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    send(event: string, data: any) { if (seat === 0) receive(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const players = [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));
  const server = new YGOGameServer({ players: clients, ygoCoreProps: { players, options: { shuffleDecks: false } }, rules: { ...ROOMS[kind] } } as any);
  const start = () => clients.forEach((c) => c.say("client:ready"));
  if (started) start();
  const core: any = server.ygo;
  const send = (type: string, data: object) => clients[0].say("server:exec", { type: `ygo:commands:${type}`, data });

  let page: any;
  /** The page of player 0, opened now; the one that was open is gone. */
  const open = async () => {
    page?.serverActions.onDestroy();
    page = pageOf((event, data) => clients[0].say(event, data));
    receive = (event, data) => { if (event === "server:game-state") shown = page.serverActions.processServerCommand(event, data); else void page.serverActions.processServerCommand(event, data); };
    let shown: Promise<void> | undefined;
    clients[0].say("server:game-state");
    await shown;
    return page;
  };
  return {
    core, send, open, start,
    exec: (type: string, data: object) => send("exec", { command: { type, data } }),
    draw: () => send("exec", { command: { type: "DrawFromDeckCommand", data: { player: 0, numberOfCards: 1 } } }),
    at: (): number => core.peek().commandId,
  };
}
type Room = ReturnType<typeof room>;

const UNDONE: [string, (r: Room, after: number[]) => void][] = [
  ["a jump back", (r, after) => r.send("goto_command", { commandId: after[1] })],
  ["two undos", (r) => { r.send("previous", {}); r.send("previous", {}); }],
  ["a play step with a move still ahead", (r) => { r.send("previous", {}); r.send("previous", {}); r.send("play", {}); }],
];

const board = (core: any) => ({
  at: core.peek()?.commandId, turn: [core.state.turn, core.state.turnPlayer, core.state.phase, core.state.turnPriority],
  fields: core.state.fields.map((f: any) => [f.lp, f.hand.length, f.mainDeck.length, f.graveyard.map((c: any) => c.id), f.monsterZone.map((c: any) => c && `${c.id} ${c.position}`)]),
});

describe.each(Object.keys(ROOMS) as RoomKind[])("a page loaded again after timeline moves (%s)", (kind) => {
  it.each<[string, (r: Room, after: number[]) => void]>([
    ["a jump back, then new moves", (r, after) => { r.send("goto_command", { commandId: after[1] }); r.draw(); r.draw(); }],
    ["two jumps back, then a new move", (r, after) => { r.send("goto_command", { commandId: after[2] }); r.send("goto_command", { commandId: after[0] }); r.draw(); }],
    ["an undo, a redo and a new move", (r) => { r.send("previous", {}); r.send("previous", {}); r.send("next", {}); r.draw(); }],
    ["an undo, a play step and a new move", (r) => { r.send("previous", {}); r.send("previous", {}); r.send("play", {}); r.draw(); }],
    ["a play step last", (r) => { r.send("previous", {}); r.send("previous", {}); r.send("play", {}); }],
  ])("%s: the server's board, with nothing left to play", async (_, moves) => {
    const r = room(kind);
    const after = [0, 1, 2, 3].map(() => { r.draw(); return r.at(); });
    moves(r, after);
    const duel = await r.open();
    expect(duel.commands.isBusy()).toBe(false);
    expect(board(duel.ygo)).toEqual(board(r.core));
    expect(duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it("random duels with undo, redo, play and jumps: the server's board", async () => {
    const off: string[] = [];
    for (let seed = 1; seed <= 100; seed++) {
      let s = seed * 7919;
      const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
      const r = room(kind);
      // With only a priority change ahead the server moves without telling anyone.
      const ahead = () => r.core.commands.toArray().slice(r.core.commands.index + 1).some((c: any) => !r.core.commands.isUnremovable(c));
      for (let n = 0; n < 40; n++) {
        const player = rnd(2), z = player ? "2" : "", { hand, monsterZone } = r.core.state.fields[player];
        const free = monsterZone.findIndex((c: any) => !c), back = r.core.commands.index - 1 - rnd(4), what = rnd(9);
        if (what === 0 && back > 6) r.send("goto_command", { commandId: r.core.commands.at(back).commandId });
        else if (what === 1 && r.core.commands.index > 8) r.send("previous", {});
        else if (what === 2 && ahead()) r.send("next", {});
        else if (what === 3 && ahead()) r.send("play", {});
        else if (what === 4) r.exec("PlayerPriorityCommand", { player: 1 - r.core.state.turnPriority });
        else if (what === 5 && player === 0 && hand.length && free >= 0) r.exec("NormalSummonCommand", { player, id: hand[0].id, originZone: `H${z}-1`, zone: `M${z}-${free + 1}` });
        else r.exec("DrawFromDeckCommand", { player: 0, numberOfCards: 1 });
      }
      const duel = await r.open();
      if (JSON.stringify(board(duel.ygo)) !== JSON.stringify(board(r.core)) || duel.commands.isBusy() || duel.onBoardDesync.mock.calls.length) off.push(`${seed}: server ${r.at()}, page ${duel.ygo.peek()?.commandId}`);
    }
    expect(off).toEqual([]);
  });
});

describe.each(Object.keys(ROOMS) as RoomKind[])("undone moves stay undone when the page is loaded again (%s)", (kind) => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each(UNDONE)("after %s, also the second time: three seconds later nothing moved", async (_, moves) => {
    const r = room(kind);
    const after = [0, 1, 2, 3].map(() => { r.draw(); return r.at(); });
    moves(r, after);
    const before = board(r.core);
    expect(r.core.hasNextCommand()).toBe(true);
    for (let load = 0; load < 2; load++) {
      const duel = await r.open();
      await vi.advanceTimersByTimeAsync(3000);
      expect(board(r.core)).toEqual(before);
      expect(board(duel.ygo)).toEqual(before);
    }
  });

  it("after a start, draws and undos that came while the page was still loading", async () => {
    const r = room(kind, { started: false });
    const duel = await r.open();
    Object.assign(duel, { started: false, boardBuilt: false, showEndIfAlreadyOver() { } });
    r.start();
    [0, 1, 2, 3].forEach(() => r.draw());
    r.send("previous", {});
    r.send("previous", {});
    const before = board(r.core);
    duel.boardBuilt = true;
    duel.startDuel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(board(r.core)).toEqual(before);
    expect(board(duel.ygo)).toEqual(before);
    expect(duel.events.dispatch).toHaveBeenCalledWith("update-game-ui-config", { startReplay: true });
  });

  it("an undo that came before the state, which has it and a move after it, is not played again", async () => {
    const r = room(kind);
    const duel = await r.open();
    Object.assign(duel, { started: false, boardBuilt: false, showEndIfAlreadyOver() { } });
    r.draw(); r.draw(); r.draw();
    r.send("previous", {});
    r.draw();
    duel.serverActions.playedIds.clear();
    await duel.serverActions.server.getGameState();
    await vi.advanceTimersByTimeAsync(10);
    duel.boardBuilt = true;
    duel.startDuel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(board(duel.ygo)).toEqual(board(r.core));
  });

  it("passes that came while the page loaded: an automatic pass looks at where they end", async () => {
    const r = room(kind);
    const duel = await r.open();
    Object.assign(duel, { started: false, boardBuilt: false, isGameActive: true, showEndIfAlreadyOver() { }, passPriority: vi.fn(), continuousAccept: true });
    const pass = (player: number) => duel.serverActions.processServerCommand("server:exec", { type: "ygo:commands:exec", data: { command: { type: "PlayerPriorityCommand", data: { player }, commandId: 100 + id++ } } });
    let id = 0;
    const me = duel.perspective.playerIndex, first = duel.ygo.state.turnPriority;
    // It goes back and forth and ends with the other player.
    for (let player = 1 - first, i = 0; i < 6 || player !== me; i++, player = 1 - player) pass(player);
    duel.boardBuilt = true;
    duel.startDuel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(duel.ygo.state.turnPriority).toBe(1 - me);
    expect(duel.passPriority).not.toHaveBeenCalled();
  });

  it("a move that fails among those that came while the page loaded: the duel is asked for again", async () => {
    const r = room(kind);
    const duel = await r.open();
    Object.assign(duel, { started: false, boardBuilt: false, isGameActive: true, showEndIfAlreadyOver() { } });
    r.draw(); r.draw();
    const { exec } = duel.ygo;
    duel.ygo.exec = (command: any) => { duel.ygo.exec = exec; return { command, success: false }; };
    duel.boardBuilt = true;
    duel.startDuel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(board(duel.ygo)).toEqual(board(r.core));
    expect(duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it.each([100, 400, 499])("draws and undos %i ms after a live start", async (wait) => {
    const r = room(kind, { started: false });
    const duel = await r.open();
    r.start();
    await vi.advanceTimersByTimeAsync(wait);
    const hand = r.core.state.fields[0].hand.length;
    r.draw();
    r.draw();
    r.send("previous", {});
    r.send("previous", {});
    const before = board(r.core);
    await vi.advanceTimersByTimeAsync(3000);
    expect(board(r.core)).toEqual(before);
    expect(board(duel.ygo)).toEqual(before);
    expect(r.core.state.fields[0].hand).toHaveLength(hand);
  });

  it("a duel that starts without moves asks for no \"play\"", async () => {
    const r = room(kind, { started: false });
    const duel = await r.open();
    const play = vi.spyOn(duel.serverActions.controls, "play");
    r.start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(play).not.toHaveBeenCalled();
  });

  it("a plain move that fails among them is only logged, and the moves after it still play", async () => {
    const r = room(kind);
    r.draw(); r.draw();
    let failed = false;
    const exec = YGOCore.prototype.exec;
    const move = vi.spyOn(YGOCore.prototype, "exec").mockImplementation(function (this: any, command: any) {
      if (failed || command.baseType !== "DrawFromDeckCommand") return exec.call(this, command);
      failed = true;
      throw new Error("card not found");
    });
    const duel = await r.open();
    move.mockRestore();
    expect(failed).toBe(true);
    expect(duel.onBoardDesync).not.toHaveBeenCalled();
    expect(duel.commands.isBusy()).toBe(false);
    expect(duel.ygo.peek().commandId).toBe(r.at());
  });

  it("a jump that fails among them is told once, and the moves after it still play", async () => {
    const r = room(kind);
    r.draw();
    const first = r.at();
    r.draw();
    r.send("goto_command", { commandId: first });
    const jump = vi.spyOn(YGOCore.prototype, "goToCommand").mockImplementationOnce(() => { throw new Error("card not found"); });
    const duel = await r.open();
    jump.mockRestore();
    expect(duel.onBoardDesync).toHaveBeenCalledTimes(1);
    expect(duel.commands.isBusy()).toBe(false);
    r.draw();
    await vi.advanceTimersByTimeAsync(3000);
    expect(duel.ygo.peek().commandId).toBe(r.at());
    expect(duel.onBoardDesync).toHaveBeenCalledTimes(1);
  });
});

describe("the notice of a board out of step", () => {
  it("waits for the screen when the moves the duel is opened with failed", () => {
    const duel = pageOf(() => { });
    delete duel.onBoardDesync;
    Object.assign(duel, { started: false, boardDesynced: false, assist: {}, showEndIfAlreadyOver() { } });
    const shown = () => duel.events.dispatch.mock.calls.filter(([event]: [string]) => event === "board-desync").length;
    duel.onBoardDesync(new Error("a jump failed"));
    expect(shown()).toBe(0);
    duel.startDuel();
    expect(shown()).toBe(1);
  });
});

/** A duel opened on this page alone with the moves of another one, as a saved replay or in the editor. */
function openWithMoves(gameMode: "REPLAY" | "EDITOR") {
  const live = room("open");
  live.draw(); live.draw(); live.draw();
  const { commands } = live.core.getReplayData();
  const client = new LocalYGOPlayerClient("p0", YGOClientType.PLAYER);
  const players = [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));
  const { ygo } = new LocalYGOPlayerServer(client, { players, commands, options: { shuffleDecks: false } } as any).game;
  const duel = pageOf((event, data) => client.send(event, data), gameMode);
  Object.assign(duel, { started: false, boardBuilt: false, showEndIfAlreadyOver() { } });
  client.onMessage((event, data) => { void duel.serverActions.processServerCommand(event, data); });
  client.send("server:game-state");
  return { live: live.core, client, ygo, duel };
}

describe.each(["REPLAY", "EDITOR"] as const)("a duel opened with moves of its own (%s)", (gameMode) => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("plays by itself to its end once its page is up", async () => {
    const { live, ygo, duel } = openWithMoves(gameMode);
    // A slow page: its board takes ten seconds, its screen two more.
    await vi.advanceTimersByTimeAsync(10000);
    duel.boardBuilt = true;
    duel.serverActions.server.setClientReady();
    await vi.advanceTimersByTimeAsync(2000);
    duel.startDuel();
    expect(ygo.state.fields[0].hand).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(20000);
    expect(ygo.hasNextCommand()).toBe(false);
    expect(board(ygo)).toEqual(board(live));
    expect(board(duel.ygo)).toEqual(board(live));
  });

  it("does not play by itself when somebody moved it right after the start", async () => {
    const { client, ygo, duel } = openWithMoves(gameMode);
    await vi.advanceTimersByTimeAsync(1);
    duel.boardBuilt = true;
    duel.serverActions.server.setClientReady();
    duel.startDuel();
    client.send("server:exec", { type: "ygo:commands:goto_command", data: { commandId: duel.ygo.commands.at(3).commandId } });
    const before = board(ygo);
    expect(ygo.hasNextCommand()).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(board(ygo)).toEqual(before);
    expect(board(duel.ygo)).toEqual(before);
  });
});
