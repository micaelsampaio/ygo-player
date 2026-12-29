/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** A skipped move that fails: the page asks the duel server (a real YGOGameServer) once for the whole duel, and ends on its board. */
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
import { YGODuel } from "../../YGODuel";
import { YGOPerspective } from "../../YGOPerspective";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { RESUME_TIMEOUT_MS, YGOServerActions } from "../../YGOServerActions";
import { YGOCommandsController } from "./YGOCommandsController";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
const players = () => [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));

/** Player 1's page and the server. `answer: false`: the server does not answer the second request. */
async function room({ hiddenInfo = false, answer = true } = {}) {
  let receive: (event: string, data: any) => void = () => { };
  const asked: number[] = [], late: (() => void)[] = [], seen: string[] = [];
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    send(event: string, data: any) { if (seat === 1) receive(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const server = new YGOGameServer({ players: clients, rules: { hiddenInfo }, ygoCoreProps: { players: players(), options: { shuffleDecks: false } } } as any);
  const duel: any = Object.create(YGODuel.prototype);
  const fetchCardsById = vi.fn(async (ids: number[]) => ids.map(card));
  Object.assign(duel, {
    started: true, boardBuilt: true, isGameActive: true, actionManager: { clearAction() { } }, config: { gameMode: "DUEL", options: {}, actions: { fetchCardsById } }, perspective: new YGOPerspective(),
    client: {
      username: "p1", type: YGOClientType.PLAYER, onMessage() { }, onDisconnect() { },
      send: (event: string, data: any) => {
        if (event === "server:game-state") asked.push(Date.now());
        if (event === "server:game-state" && asked.length > 1 && !answer) late.push(() => clients[1].say(event, data));
        else clients[1].say(event, data);
      },
    },
    updateField: vi.fn(), requestRender: vi.fn(), clearActions: vi.fn(), preloadOpeningHand() { }, onBoardDesync: vi.fn(), passPriority: vi.fn(),
    events: new EventBus(), loadingTask: { completeTask: vi.fn() }, tasks: { startTask() { }, completeTask() { } }, logger: new YGOPlayerLogger(vi.fn()),
  });
  duel.commands = new YGOCommandsController(duel);
  duel.serverActions = new YGOServerActions(duel, duel.client);
  duel.serverActions.controls.play = () => { }; // no undone move is played again by itself
  let loaded: Promise<void> | undefined;
  receive = (event, data) => {
    if (event === "server:game-state" || event === "server:exec") { seen.push(JSON.stringify(data)); loaded = duel.serverActions.processServerCommand(event, data); }
  };
  duel.client.send("server:game-state");
  await loaded;
  clients.forEach((c) => c.say("client:ready"));
  const send = (type: string, data: object, seat = 0) => clients[seat].say("server:exec", { type: `ygo:commands:${type}`, data });
  const exec = (type: string, data: object, seat = 0) => send("exec", { command: { type, data } }, seat);
  const core: any = server.ygo;
  const r = {
    duel, core, asked, late, seen, send, exec, fetchCardsById,
    draw: (seat = 0) => exec("DrawFromDeckCommand", { player: seat, numberOfCards: 1 }, seat),
    summon: (slot: number) => exec("NormalSummonCommand", { player: 0, id: core.state.fields[0].hand[0].id, originZone: "H-1", zone: `M-${slot}` }),
    settle: async () => { for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(500); },
    /** The next skipped move of this kind fails on this page. */
    failNext: (type: string, how: "throws" | "refuses") => {
      const live = duel.ygo.exec.bind(duel.ygo);
      let done = false;
      duel.ygo.exec = (c: any) => {
        if (done || !duel.commands.isRecovering() || c.baseType !== type) return live(c);
        done = true;
        if (how === "throws") throw new Error("it can't");
        return { command: c, success: false };
      };
    },
  };
  await r.settle();
  return r;
}
type Room = Awaited<ReturnType<typeof room>>;

const board = (core: any) => ({
  at: core.peek()?.commandId, turn: [core.state.turn, core.state.turnPlayer, core.state.phase, core.state.turnPriority],
  fields: core.state.fields.map((f: any) => [f.lp, ...[f.hand, f.monsterZone, f.graveyard, f.mainDeck].map((z) => z.map((c: any) => c && `${c.id} ${c.position}`))]),
});
const same = (r: Room) => expect(board(r.duel.ygo)).toEqual(board(r.core));

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => { }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("a skipped move that fails", () => {
  it.each<[string, (r: Room) => void]>([
    ["throws", (r) => r.failNext("NormalSummonCommand", "throws")],
    ["is refused", (r) => r.failNext("NormalSummonCommand", "refuses")],
    ["finds its card gone", (r) => { r.duel.ygo.state.fields[0].hand.shift(); }],
    ["finds its zone taken", (r) => { const f = r.duel.ygo.state.fields[0]; f.monsterZone[0] = f.mainDeck.pop(); }],
    ["finds the deck empty", (r) => { r.duel.ygo.state.fields[0].mainDeck.length = 0; }],
  ])("%s: the page ends on the server's board, asks once, and nobody is told", async (_, spoil) => {
    const r = await room();
    r.draw();
    spoil(r);
    r.summon(1); r.draw(); r.summon(2); r.draw(1);
    expect(r.duel.commands.waiting).toBeGreaterThan(3);
    r.duel.skipToNow();
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2); // the page load, and this
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
    expect(r.duel.commands.isBusy()).toBe(false);
    // Its cards are known: nothing is downloaded again.
    expect(r.fetchCardsById).toHaveBeenCalledTimes(1);
    // The duel goes on from there.
    r.draw(); r.summon(3);
    await r.settle();
    same(r);
  });

  async function failed(options?: Parameters<typeof room>[0]) {
    const r = await room(options);
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1); r.draw();
    r.duel.skipToNow();
    return r;
  }

  it("moves that come before and after the answer play once", async () => {
    const r = await failed({ answer: false });
    r.draw(); r.summon(2);
    await vi.advanceTimersByTimeAsync(100);
    r.draw();
    r.late[0]();
    r.draw(); r.summon(3);
    await r.settle();
    same(r);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it("undone moves stay undone", async () => {
    const r = await room();
    r.draw(); r.draw(); r.summon(1);
    r.send("previous", {}); r.send("previous", {});
    await r.settle();
    r.draw();
    r.failNext("NormalSummonCommand", "refuses");
    r.summon(2); r.draw(); r.draw();
    r.duel.skipToNow();
    await r.settle();
    same(r);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it.each(["a jump", "a redo", "a play step"])("%s earlier in the duel: the page ends on the server's board, and follows it from there", async (step) => {
    const r = await room();
    r.draw(); r.draw(); r.summon(1); r.draw();
    await r.settle();
    const { commandId } = r.core.peek();
    if (step === "a jump") r.send("goto_command", { commandId: commandId - 2 });
    else { r.send("previous", {}); r.send("previous", {}); r.send(step === "a redo" ? "next" : "play", {}); }
    r.draw(); r.draw();
    await r.settle();
    same(r);
    r.draw();
    r.failNext("DrawFromDeckCommand", "refuses");
    r.draw(); r.draw();
    r.duel.skipToNow();
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
    r.draw();
    await r.settle();
    same(r);
  });

  it("the last move of the answer throws: the notice, and later moves still play", async () => {
    const r = await room({ answer: false });
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1);
    r.duel.skipToNow();
    const build = r.duel.buildYGO;
    r.duel.buildYGO = (...args: any[]) => { build.apply(r.duel, args); r.failNext("NormalSummonCommand", "throws"); };
    r.late[0]();
    await r.settle();
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    const { hand } = r.duel.ygo.state.fields[0], before = hand.length;
    r.draw();
    await r.settle();
    expect(hand).toHaveLength(before + 1);
    expect(r.duel.commands.isBusy()).toBe(false);
  });

  it("a step of the answer that throws counts as failed too", async () => {
    const r = await room({ answer: false });
    r.draw(); r.draw(); r.send("previous", {});
    await r.settle();
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1);
    r.duel.skipToNow();
    const build = r.duel.buildYGO;
    r.duel.buildYGO = (...args: any[]) => { build.apply(r.duel, args); r.duel.ygo.undo = () => { throw new Error("it can't"); }; };
    r.duel.onBoardResynced = vi.fn();
    r.late[0]();
    await r.settle();
    expect(r.duel.onBoardDesync).toHaveBeenCalled();
    expect(r.duel.onBoardResynced).not.toHaveBeenCalled();
  });

  it("the notice goes when a later skip brought the server's board, not before, and can come back", async () => {
    const r = await failed({ answer: false });
    delete r.duel.onBoardDesync; // the duel's own
    Object.assign(r.duel, { boardDesynced: false, assist: {} });
    const shown: boolean[] = [];
    r.duel.events.on("board-desync", ({ notice }: any) => shown.push(!!notice));
    const skipFails = () => { r.draw(); r.failNext("DrawFromDeckCommand", "throws"); r.draw(); r.draw(); r.duel.skipToNow(); };
    await r.settle();
    expect(shown).toEqual([true]);
    skipFails();
    expect(shown).toEqual([true]);
    r.late[1]();
    await r.settle();
    same(r);
    expect(shown).toEqual([true, false]);
    skipFails();
    await r.settle();
    expect(shown).toEqual([true, false, true]);
  });

  it("no answer: the notice shows, and an answer that comes later is not used", async () => {
    const r = await failed({ answer: false });
    await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS - 100);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    const { ygo } = r.duel;
    r.late[0]();
    await r.settle();
    expect(r.duel.ygo).toBe(ygo);
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
  });

  it("the line drops before the answer: the notice shows, once", async () => {
    const r = await failed({ answer: false });
    r.duel.serverActions.onConnectionDropped();
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    await r.settle();
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    expect(r.asked).toHaveLength(2);
  });

  it("a duel that can't be built from the answer either: the notice, and no second request", async () => {
    const r = await failed({ answer: false });
    const build = r.duel.buildYGO;
    r.duel.buildYGO = (...args: any[]) => { build.apply(r.duel, args); r.failNext("NormalSummonCommand", "refuses"); };
    r.late[0]();
    await r.settle();
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    expect(r.asked).toHaveLength(2);
  });

  it("a defeat waits: the notice instead, and the result still plays", async () => {
    const r = await room();
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1);
    r.exec("AdmitDefeatCommand", { player: 0 });
    r.duel.skipToNow();
    expect(r.duel.onBoardDesync).toHaveBeenCalledTimes(1);
    expect(r.asked).toHaveLength(1);
    expect(r.duel.commands.isEnding()).toBe(true);
  });

  it("a second skip that fails asks again", async () => {
    const r = await failed();
    await r.settle();
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(2); r.draw();
    r.duel.skipToNow();
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(3);
  });

  it("without a skip nothing is asked", async () => {
    const r = await room();
    r.draw();
    r.duel.ygo.state.fields[0].hand.shift();
    r.summon(1); r.draw();
    await r.settle();
    expect(r.asked).toHaveLength(1);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
  });

  it("who listens to the duel hears the new moves, and is not told the old ones again", async () => {
    const r = await room();
    r.exec("PlayerRemoteActionCommand", { player: 0, action: "WAIT" });
    r.exec("ChatCommand", { username: "p0", message: "hello" });
    await r.settle();
    const heard: string[] = [], logs = vi.fn(), chat = vi.fn(), turn = vi.fn(), lines = vi.fn();
    r.duel.ygo.events.on("command-executed", ({ command }: any) => heard.push(command.baseType));
    r.duel.ygo.events.on("chat-message", chat);
    r.duel.ygo.events.on("set-duel-turn", turn);
    r.duel.events.on("system-chat-message", lines);
    r.duel.events.on("logs-updated", logs);
    r.duel.continuousAccept = true;
    r.draw();
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1); r.draw();
    r.duel.skipToNow();
    await r.settle();
    expect(heard).toEqual(["DrawFromDeckCommand", "DrawFromDeckCommand"]);
    expect([chat, turn, lines].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    expect(logs.mock.lastCall![0]).toBe(r.duel.ygo.duelLog.logs);
    expect(r.duel.continuousAccept).toBe(true);
    r.exec("ChatCommand", { username: "p0", message: "again" });
    await r.settle();
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it("hidden cards stay hidden, and the page is sent none of them", async () => {
    const r = await room({ hiddenInfo: true });
    r.draw(); r.draw(1);
    r.failNext("NormalSummonCommand", "throws");
    r.summon(1); r.draw(); r.draw();
    r.duel.skipToNow();
    await r.settle();
    expect(r.asked).toHaveLength(2);
    expect(r.duel.onBoardDesync).not.toHaveBeenCalled();
    const [mine, theirs] = [r.duel.ygo.state.fields[1], r.duel.ygo.state.fields[0]], server = r.core.state.fields;
    expect(theirs.hand.map((c: any) => c.id)).toEqual(server[0].hand.map(() => 0));
    expect(theirs.mainDeck.every((c: any) => c.id === 0)).toBe(true);
    expect(theirs.monsterZone.map((c: any) => c?.id)).toEqual(server[0].monsterZone.map((c: any) => c?.id));
    expect(mine.hand.map((c: any) => c.id)).toEqual(server[1].hand.map((c: any) => c.id));
    for (const { id, name } of server[0].hand) {
      expect(r.seen.some((m) => m.includes(`"${name}"`))).toBe(false);
      expect(r.duel.ygo.state.getCardData(id)).toBeNull();
    }
  });
});
