/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** Timeline moves that wait behind an animation, with the messages a real YGOGameServer sends: the page ends where the server is. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YGOClientType, YGOCore, YGOGameServer } from "ygo-core";

vi.mock("../../../duel-events", async () => {
  const { YGOCommandHandler } = await import("../YGOCommandHandler");
  class LogHandler extends YGOCommandHandler {
    constructor(private props: any) { super(props.event.type); }
    start() { setTimeout(() => this.props.onCompleted(), 300); }
    finish() { }
  }
  return { getDuelEventHandler: () => LogHandler };
});

import { YGODuel } from "../../YGODuel";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { YGOServerActions } from "../../YGOServerActions";
import { YGOCommandsController } from "./YGOCommandsController";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
const players = () => [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));

/** `playsOn`: the page asks for the next step by itself while it plays. */
function room({ playsOn = true } = {}) {
  let receive: (event: string, data: any) => void = () => { };
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    send(event: string, data: any) { if (seat === 1) receive(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const server = new YGOGameServer({ players: clients, ygoCoreProps: { players: players(), options: { shuffleDecks: false } } } as any);

  let down = false;
  const newPage = () => {
    const duel: any = Object.create(YGODuel.prototype);
    Object.assign(duel, {
      started: true, boardBuilt: true, config: { gameMode: "DUEL" }, perspective: { playerIndex: 1 },
      client: { type: YGOClientType.PLAYER, send: (event: string, data: any) => clients[1].say(event, data), onMessage() { }, onDisconnect() { } },
      ygo: new YGOCore({ players: players(), options: { shuffleDecks: false } } as any),
      updateField: vi.fn(), requestRender: vi.fn(), clearActions: vi.fn(), onBoardDesync: vi.fn(), passPriority: vi.fn(), events: { dispatch: vi.fn() },
      tasks: { startTask() { }, completeTask() { } }, logger: new YGOPlayerLogger(vi.fn()),
    });
    duel.commands = new YGOCommandsController(duel);
    duel.serverActions = new YGOServerActions(duel, duel.client);
    if (!playsOn) duel.serverActions.controls.play = () => { };
    duel.bindCoreEvents();
    receive = (event, data) => {
      if (down) return;
      if (event !== "server:game-state") { if (event === "server:exec") void duel.serverActions.processServerCommand(event, data); return; }
      loaded = duel.serverActions.processServerCommand(event, data);
    };
    return duel;
  };
  let loaded: Promise<void> | undefined;
  let duel = newPage();
  clients.forEach((c) => c.say("client:ready"));

  const send = (type: string, data: object, seat = 0) => clients[seat].say("server:exec", { type: `ygo:commands:${type}`, data });
  const core: any = server.ygo;
  return {
    get duel() { return duel; }, core, send,
    /** The page is loaded again: the server sends it all that happened. */
    reload: async () => {
      duel.serverActions.onDestroy();
      duel.commands.clearCommandsQueue();
      duel.client.send = () => { };
      duel = newPage();
      Object.assign(duel, { createYGO: async () => { }, preloadOpeningHand() { } });
      clients[1].say("server:game-state");
      await loaded;
    },
    /** The page's line is down while `missed` happens; `live` happens once it is back and asks for what it missed. */
    cut: async (missed: () => void, live: () => void) => {
      const { serverActions } = duel, last = serverActions.lastReceivedCommandId;
      duel.assist = { onReconnect: () => () => { }, resume: async () => {
        live();
        return { success: true, commands: server.commands.filter((c: any) => (c.data?.command?.commandId ?? -1) > last).map((c) => JSON.parse(JSON.stringify(c))) };
      } };
      serverActions.onConnectionDropped();
      down = true; missed(); down = false;
      await serverActions.resumeAfterReconnect();
    },
    exec: (type: string, data: object) => send("exec", { command: { type, data } }),
    draw: () => send("exec", { command: { type: "DrawFromDeckCommand", data: { player: 0, numberOfCards: 1 } } }),
    goto: (commandId: number) => send("goto_command", { commandId }),
    at: (): number => core.peek().commandId,
  };
}

const board = (core: any) => ({
  at: core.peek()?.commandId, turn: [core.state.turn, core.state.turnPlayer, core.state.phase, core.state.turnPriority],
  fields: core.state.fields.map((f: any) => [f.lp, ...[f.hand, f.monsterZone, f.graveyard, f.mainDeck].map((z) => z.map((c: any) => c && `${c.id} ${c.position}`))]),
});

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("cancelAnimationFrame", () => { }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** Five draws have played, and a sixth animates. */
function whileAMoveAnimates() {
  const r = room();
  const after: number[] = [];
  for (let i = 0; i < 5; i++) { r.draw(); after.push(r.at()); }
  vi.advanceTimersByTime(60_000);
  expect(board(r.duel.ygo)).toEqual(board(r.core));
  r.draw();
  vi.advanceTimersByTime(50);
  expect(r.duel.commands.isAnimating()).toBe(true);
  return Object.assign(r, { after });
}
type Room = ReturnType<typeof whileAMoveAnimates>;

describe("a timeline move that waits behind an animation", () => {
  it.each<[string, (r: Room) => void]>([
    ["a jump", (r) => { r.goto(r.after[2]); }],
    ["two jumps back (undo pressed twice in a bot duel)", (r) => { r.goto(r.after[3]); r.goto(r.after[1]); }],
    ["a jump back and one forward", (r) => { r.goto(r.after[1]); r.goto(r.after[3]); }],
    ["a jump, then a new move", (r) => { r.goto(r.after[2]); r.draw(); }],
    ["jumps and moves in a row", (r) => { r.goto(r.after[3]); r.draw(); r.goto(r.after[1]); r.goto(r.after[2]); r.draw(); r.draw(); }],
    ["a jump, then two redos", (r) => { r.goto(r.after[0]); r.send("next", {}); r.send("next", {}); }],
    ["a jump, then a redo and a new move", (r) => { r.goto(r.after[0]); r.send("next", {}); r.draw(); }],
    ["a jump, then play steps", (r) => { r.goto(r.after[0]); r.send("play", {}); r.send("play", {}); }],
    ["a pause, then a new move", (r) => { r.send("pause", {}); r.draw(); }],
    ["a jump and a pause, then a new move", (r) => { r.goto(r.after[2]); r.send("pause", {}); r.draw(); }],
    ["a pause, then a jump back and a new move", (r) => { r.send("pause", {}); r.goto(r.after[1]); r.draw(); }],
    ["a jump, then an undo", (r) => { r.goto(r.after[3]); r.send("previous", {}); r.draw(); }],
  ])("%s: the page ends where the server is", (_, moves) => {
    const r = whileAMoveAnimates();
    moves(r);
    vi.advanceTimersByTime(60_000);
    expect(board(r.duel.ygo)).toEqual(board(r.core));
    expect(r.duel.commands.isAnimating()).toBe(false);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it("a pause that waits behind a play step stops the playing", () => {
    const r = whileAMoveAnimates();
    r.goto(r.after[0]); r.send("play", {}); r.send("pause", {});
    vi.advanceTimersByTime(60_000);
    expect(r.at()).toBe(r.after[1]);
    expect(board(r.duel.ygo)).toEqual(board(r.core));
  });

  it.each(["nextCommand", "play"] as const)("a %s from elsewhere on the timeline leaves what comes after it for after it", (step) => {
    const r = whileAMoveAnimates();
    r.duel.commands[step]({ commandId: r.after[1] });
    r.duel.commands.goToCommand({ commandId: r.after[3] });
    vi.advanceTimersByTime(60_000);
    expect(r.duel.ygo.peek().commandId).toBe(r.after[3]);
  });

  it("the moves after a jump still animate, one by one", () => {
    const r = whileAMoveAnimates();
    r.goto(r.after[2]);
    const id = r.at();
    r.draw(); r.draw();
    vi.advanceTimersByTime(400);
    expect(r.duel.commands.isAnimating()).toBe(true);
    expect(r.duel.ygo.peek().commandId).toBeGreaterThan(id);
    expect(r.duel.ygo.peek().commandId).toBeLessThan(r.at());
    vi.advanceTimersByTime(60_000);
    expect(board(r.duel.ygo)).toEqual(board(r.core));
  });
});

describe("a page loaded again after a pause", () => {
  it.each<[string, (r: ReturnType<typeof room>) => void]>([
    ["then moves", (r) => { r.draw(); r.draw(); r.draw(); }],
    ["then an undo", (r) => { r.draw(); r.send("previous", {}); }],
    ["then nothing", () => { }],
  ])("%s: the page ends where the server is", async (_, moves) => {
    const r = room();
    r.draw(); r.draw(); r.draw(); r.send("pause", {});
    moves(r);
    await r.reload();
    vi.advanceTimersByTime(60_000);
    expect(board(r.duel.ygo)).toEqual(board(r.core));
  });
});

describe("a pause when moves were missed", () => {
  it.each<[string, (r: Room) => void, (r: Room) => void]>([
    ["comes before them", (r) => { r.draw(); r.draw(); r.draw(); }, (r) => { r.send("pause", {}); }],
    ["comes before them, and moves after it", (r) => { r.draw(); }, (r) => { r.draw(); r.send("pause", {}); r.draw(); }],
    ["is missed too", (r) => { r.draw(); r.send("pause", {}); r.draw(); }, () => { }],
  ])("%s: the page ends where the server is", async (_, missed, live) => {
    const r = whileAMoveAnimates();
    vi.advanceTimersByTime(60_000);
    await r.cut(() => missed(r), () => live(r));
    vi.advanceTimersByTime(60_000);
    expect(board(r.duel.ygo)).toEqual(board(r.core));
    expect(r.duel.commands.isBusy()).toBe(false);
  });
});

/**
 * With pages loaded again, or whose line was down, on the way: only what such a page takes in its order
 * (moves and pauses; undos too when it was loaded again).
 */
it.each([["undo, redo, play, pause and jumps", ""], ["undo, pause and reloads", "reload"], ["undo, pause and a line that was down", "cut"]] as const)("random duels with %s: the page ends where the server is", async (_, trouble) => {
  const off: unknown[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    let s = seed * 7919;
    const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    const r = room({ playsOn: !trouble });
    // With only a priority change ahead the server moves without telling anyone: not a jump's doing.
    const ahead = () => r.core.commands.toArray().slice(r.core.commands.index + 1).some((c: any) => !r.core.commands.isUnremovable(c));
    const move = (steps = true) => {
      const player = rnd(2), z = player ? "2" : "", { hand, monsterZone } = r.core.state.fields[player];
      const free = monsterZone.findIndex((c: any) => !c), taken = monsterZone.findIndex((c: any) => c), back = r.core.commands.index - 1 - rnd(4);
      let kind = rnd(10);
      if (trouble && [0, 2, 3].includes(kind) || !steps && kind === 1) kind = 4;
      if (kind === 0 && back > 6) r.goto(r.core.commands.at(back).commandId);
      else if (kind === 1 && r.core.commands.index > 8) r.send("previous", {});
      else if (kind === 2 && ahead()) r.send("next", {});
      else if (kind === 3 && ahead()) r.send("play", {});
      else if (kind === 4 && rnd(2)) r.send("pause", {});
      else if (kind === 4) r.exec("PlayerPriorityCommand", { player: 1 - r.core.state.turnPriority });
      else if (kind === 5 && hand.length && free >= 0) r.exec("NormalSummonCommand", { player, id: hand[0].id, originZone: `H${z}-1`, zone: `M${z}-${free + 1}` });
      else if (kind === 6 && taken >= 0) r.exec("SendCardToGYCommand", { player, id: monsterZone[taken].id, originZone: `M${z}-${taken + 1}` });
      else r.exec("DrawFromDeckCommand", { player, numberOfCards: 1 });
    };
    const some = () => { for (let i = rnd(4); i > 0; i--) move(false); };
    for (let n = 0; n < 50; n++) {
      if (trouble && rnd(12) === 0) await (trouble === "reload" ? r.reload() : r.cut(some, some));
      move();
      if (rnd(3) === 0) vi.advanceTimersByTime(rnd(900));
    }
    vi.advanceTimersByTime(120_000);
    if (JSON.stringify(board(r.duel.ygo)) !== JSON.stringify(board(r.core)) || r.duel.commands.isAnimating() || r.duel.onBoardDesync.mock.calls.length) off.push(`${seed}: server ${board(r.core).at}, page ${board(r.duel.ygo).at}`);
  }
  expect(off).toEqual([]);
}, 30_000); // 300 duels take about 2 s, more than twice that on a busy computer
