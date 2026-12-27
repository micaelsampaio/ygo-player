/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
import { expect, vi } from "vitest";
import { YGOClientType, YGOGameServer } from "ygo-core";
import { EventBus } from "../../../scripts/event-bus";
import { YGODuel } from "../../YGODuel";
import { YGOPerspective } from "../../YGOPerspective";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { YGOServerActions } from "../../YGOServerActions";
import { YGOCommandsController } from "./YGOCommandsController";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });
const players = () => [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 40 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));

/**
 * Player 1's page (or a spectator's) and the server. `answer: false`: the server does not answer the second
 * request until `late` is run. The test file mocks duel-events with a handler that takes a moment.
 */
export async function room({ hiddenInfo = false, answer = true, spectator = false } = {}) {
  let receive: (event: string, data: any) => void = () => { };
  const asked: number[] = [], late: (() => void)[] = [], seen: string[] = [];
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    send(event: string, data: any) { if (seat === 1 && !spectator) receive(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const watcher = {
    username: "w", type: YGOClientType.SPECTATOR, connect() { }, disconnect() { }, onDisconnect() { }, say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; }, send(event: string, data: any) { if (spectator) receive(event, JSON.parse(JSON.stringify(data ?? null))); },
  };
  const page = spectator ? watcher : clients[1];
  const server = new YGOGameServer({ players: clients, spectators: spectator ? [watcher] : [], rules: { hiddenInfo, allowClientUndo: true }, ygoCoreProps: { players: players(), options: { shuffleDecks: false } } } as any);
  const duel: any = Object.create(YGODuel.prototype);
  const fetchCardsById = vi.fn(async (ids: number[]) => ids.map(card));
  Object.assign(duel, {
    started: true, boardBuilt: true, isGameActive: true, actionManager: { clearAction() { } }, config: { gameMode: "DUEL", options: {}, actions: { fetchCardsById } }, perspective: new YGOPerspective(),
    client: {
      username: page.username, type: page.type, onMessage() { }, onDisconnect() { },
      send: (event: string, data: any) => {
        if (event === "server:game-state") asked.push(Date.now());
        if (event === "server:game-state" && asked.length > 1 && !answer) late.push(() => page.say(event, data));
        else page.say(event, data);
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
    /** The server's message, given to the page again or out of nowhere. */
    receive: (type: string, data: object) => receive("server:exec", { type: `ygo:commands:${type}`, data }),
    /** The next move of this kind fails on this page, or (`always`) every one. */
    failLive: (type: string, how: "throws" | "refuses", always = false) => {
      const live = duel.ygo.exec;
      let done = false;
      duel.ygo.exec = function (c: any) {
        if (done || c.baseType !== type) return live.call(this, c);
        done = !always;
        if (how === "throws") throw new Error("it can't");
        return { command: c, success: false };
      };
    },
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
export type Room = Awaited<ReturnType<typeof room>>;

export const board = (core: any) => ({
  at: core.peek()?.commandId, turn: [core.state.turn, core.state.turnPlayer, core.state.phase, core.state.turnPriority],
  fields: core.state.fields.map((f: any) => [f.lp, ...[f.hand, f.monsterZone, f.graveyard, f.mainDeck].map((z) => z.map((c: any) => c && `${c.id} ${c.position}`))]),
});
export const same = (r: Room) => expect(board(r.duel.ygo)).toEqual(board(r.core));
