/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** An undo, redo or jump asked by the page works after a redo past an "ok" in the chat (which passes priority), with a real YGOGameServer. */
import { expect, it, vi } from "vitest";
import { JSONCommand, YGOClientType, YGOGameServer } from "ygo-core";
import { YGODuel } from "../../YGODuel";
import { YGOPerspective } from "../../YGOPerspective";
import { YGOPlayerLogger } from "../../YGOPlayerLogger";
import { YGOServerActions } from "../../YGOServerActions";
import { Exec } from "./exec";
import { YGOCommandsController } from "./YGOCommandsController";

const card = (id: number) => ({ id, name: `M${id}`, type: "Effect Monster", frameType: "effect", desc: "", race: "Fiend", atk: 1000, def: 1000, level: 4 });

async function room(rules: object) {
  let page: any;
  let last: Promise<unknown> = Promise.resolve();
  const clients = [0, 1].map((seat) => ({
    username: `p${seat}`, seat, type: YGOClientType.PLAYER, connect() { }, disconnect() { }, onDisconnect() { },
    say: (() => { }) as (event: string, data?: unknown) => void,
    onMessage(cb: any) { this.say = cb; },
    send(event: string, data: any) { if (seat === 0 && page) last = page.serverActions.processServerCommand(event, JSON.parse(JSON.stringify(data ?? null))); },
  }));
  const players = [0, 1].map((p) => ({ name: `p${p}`, mainDeck: Array.from({ length: 20 }, (_, i) => card(100 * p + i + 1)), extraDeck: [] }));
  const server = new YGOGameServer({ players: clients, ygoCoreProps: { players, options: { shuffleDecks: false } }, rules } as any);
  clients.forEach((c) => c.say("client:ready"));
  const core: any = server.ygo;
  const open = async () => {
    const duel: any = Object.create(YGODuel.prototype);
    Object.assign(duel, {
      started: true, boardBuilt: true, perspective: new YGOPerspective(),
      client: { username: "p0", type: YGOClientType.PLAYER, onMessage() { }, onDisconnect() { }, send: (event: string, data: any) => clients[0].say(event, data) },
      config: { gameMode: "DUEL", options: {}, actions: { fetchCardsById: async (ids: number[]) => ids.map(card) } },
      updateField() { }, requestRender() { }, clearActions() { }, preloadOpeningHand() { }, bindGameActionEvents() { }, passPriority: vi.fn(),
      loadingTask: { completeTask() { } }, events: { dispatch() { }, on() { } }, logger: new YGOPlayerLogger(vi.fn()),
    });
    duel.commands = new YGOCommandsController(duel);
    duel.commands.processYGOLog = () => { };
    duel.serverActions = new YGOServerActions(duel, duel.client);
    page = duel;
    clients[0].say("server:game-state");
    await last;
    return duel;
  };
  const settle = () => new Promise((done) => setTimeout(done, 20));
  const exec = async (type: string, data: object) => { clients[0].say("server:exec", { type: "ygo:commands:exec", data: { command: { type, data } } }); await settle(); };
  const view = (ygo: any) => ({
    at: ygo.peek()?.commandId, ids: ygo.commands.toArray().map((c: any) => c.commandId), priority: ygo.state.turnPriority,
    hands: ygo.state.fields.map((f: any) => f.hand.length),
  });
  return { core, clients, open, settle, exec, draw: () => exec("DrawFromDeckCommand", { player: 0, numberOfCards: 1 }), view };
}

it.each([
  ["open cards", {}, false], ["a bot duel", { hiddenInfo: true, botDuel: true, assistedMode: true }, false],
  ["open cards, page loaded again", {}, true],
])("%s: undo, redo and a jump work after a redo past an \"ok\"", async (_, rules, reload) => {
  const r = await room(rules);
  let page = await r.open();
  await r.draw();
  const before = r.core.peek().commandId;
  await r.draw();
  await r.exec("PlayerPriorityCommand", { player: 1 });
  r.clients[1].say("client:chat", { message: "ok" });
  await r.settle();
  if (reload) page = await r.open();
  const same = async (hand: number) => {
    await r.settle();
    expect(r.view(page.ygo)).toEqual(r.view(r.core));
    expect(r.core.getField(0).hand).toHaveLength(hand);
  };
  await same(7);
  page.serverActions.controls.goToCommand(before);
  await same(6);
  page.serverActions.controls.nextCommand();
  await same(7);
  page.serverActions.controls.previousCommand();
  await same(6);
  page.serverActions.controls.nextCommand();
  await same(7);
  page.serverActions.controls.previousCommand();
  page.serverActions.controls.previousCommand();
  await same(5);
});

it("an \"ok\" said with undone moves ahead: undo and redo still work", async () => {
  const r = await room({});
  const page = await r.open();
  const { controls } = page.serverActions;
  const same = async (hand: number) => {
    await r.settle();
    expect(r.view(page.ygo)).toEqual(r.view(r.core));
    expect(r.core.getField(0).hand).toHaveLength(hand);
  };
  await r.draw();
  await r.exec("PlayerPriorityCommand", { player: 1 });
  await r.draw();
  await r.draw();
  controls.previousCommand();
  await same(7);
  r.clients[1].say("client:chat", { message: "hi" });
  await same(7);
  r.clients[1].say("client:chat", { message: "ok" });
  await same(7);
  controls.previousCommand();
  await same(6);
  controls.nextCommand();
  await same(7);
  controls.nextCommand();
  await same(8);
  controls.previousCommand();
  await same(7);
  controls.previousCommand();
  await same(6);
});

it("only a chat line goes before the pass it made: other moves keep the order they came in", async () => {
  const r = await room({});
  const page = await r.open();
  const ids = () => page.ygo.commands.toArray().slice(-2).map((c: any) => c.commandId);
  await r.draw();
  const drawn = r.core.peek().commandId;
  r.clients[1].say("client:chat", { message: "hi" });
  await r.settle();
  expect(ids()).toEqual([drawn, drawn + 1]);
  for (const id of [51, 50]) page.commands.exec(new Exec(page, Object.assign(new JSONCommand({ type: "PlayerPriorityCommand", data: { player: id % 2 } }), { commandId: id })));
  await r.settle();
  expect(ids()).toEqual([51, 50]);
});
