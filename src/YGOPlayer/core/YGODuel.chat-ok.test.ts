/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** "ok" in the chat passes priority on the server, which sends the pass as a move of its own: the page must not pass again. */
import { expect, it, vi } from "vitest";
import { YGOClientType, YGOGameServer } from "ygo-core";
import { YGOCommandsController } from "./components/commands-controller/YGOCommandsController";
import { YGODuel } from "./YGODuel";
import { YGOPerspective } from "./YGOPerspective";
import { YGOPlayerLogger } from "./YGOPlayerLogger";
import { YGOServerActions } from "./YGOServerActions";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });

/** A room of the real duel server with both players' pages. */
async function room(rules: object) {
  const pages: any[] = [];
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    last: Promise.resolve() as Promise<unknown>,
    send(event: string, data: any) { if (pages[seat]) this.last = pages[seat].serverActions.processServerCommand(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const players = [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 20 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));
  const server = new YGOGameServer({ players: clients, ygoCoreProps: { players, options: { shuffleDecks: false } }, rules } as any);
  clients.forEach((c) => c.say("client:ready"));
  const join = async (seat: number) => {
    const duel: any = Object.create(YGODuel.prototype);
    Object.assign(duel, {
      started: true, boardBuilt: true, perspective: new YGOPerspective(), client: { username: `p${seat}`, type: YGOClientType.PLAYER, onMessage() { }, onDisconnect() { }, send() { } },
      config: { gameMode: "DUEL", options: {}, actions: { fetchCardsById: async (ids: number[]) => ids.map(card) } },
      updateField() { }, requestRender() { }, preloadOpeningHand() { }, bindGameActionEvents() { }, passPriority: vi.fn(),
      loadingTask: { completeTask() { } }, events: { dispatch: vi.fn(), on() { } }, logger: new YGOPlayerLogger(vi.fn()),
    });
    duel.commands = new YGOCommandsController(duel);
    duel.commands.processYGOLog = () => { };
    duel.serverActions = new YGOServerActions(duel, duel.client);
    pages[seat] = duel;
    clients[seat].say("server:game-state");
    await clients[seat].last;
  };
  await join(0); await join(1);
  const settle = () => new Promise((done) => setTimeout(done, 20));
  return {
    pages, clients, join, settle,
    pass: async (player: number) => { clients[1 - player].say("server:exec", { type: "ygo:commands:exec", data: { command: { type: "PlayerPriorityCommand", data: { player } } } }); await settle(); },
    priority: () => [(server.ygo as any), pages[0].ygo, pages[1].ygo].map((core) => core.state.turnPriority),
  };
}

it.each([["open cards", {}], ["hidden cards", { hiddenInfo: true }], ["a bot duel", { hiddenInfo: true, botDuel: true, assistedMode: true }]])("%s: an \"ok\" in the chat passes priority once, for both players", async (_, rules) => {
  const r = await room(rules);
  await r.pass(1);
  expect(r.priority()).toEqual([1, 1, 1]);
  r.clients[1].say("client:chat", { message: "ok" });
  await r.settle();
  expect(r.priority()).toEqual([0, 0, 0]);
  await r.join(1);
  expect(r.priority()).toEqual([0, 0, 0]);
});

it("an \"ok\" before anybody passed does nothing", async () => {
  const r = await room({});
  r.clients[1].say("client:chat", { message: "ok" });
  await r.settle();
  expect(r.priority()).toEqual([0, 0, 0]);
});
