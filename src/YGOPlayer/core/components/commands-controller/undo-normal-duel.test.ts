/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** Duels in which no move is made to fail, with the messages a real YGOGameServer sends: undo, redo, play and jumps ask for nothing. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../duel-events", async () => {
  const { YGOCommandHandler } = await import("../YGOCommandHandler");
  class LogHandler extends YGOCommandHandler {
    constructor(private props: any) { super(props.event.type); }
    start() { setTimeout(() => this.props.onCompleted(), 300); }
    finish() { }
  }
  return { getDuelEventHandler: () => LogHandler };
});

import { board, room, type Room } from "./real-server-room.test-helper";

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => { }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const pass = (r: Room, player: number) => r.exec("PlayerPriorityCommand", { player }, 1 - player);
const ok = (r: Room, seat: number) => r.exec("ChatCommand", { username: `p${seat}`, message: "ok" }, seat);

/** Where the duel is, and its cards. Not who has priority: a redo with only a pass ahead moves it on the server alone. */
const cards = (core: any) => { const { at, fields } = board(core); return JSON.stringify({ at, fields }); };
/** The page is loaded again: a new duel that the server sends all that happened. */
async function load(r: Room) {
  const { duel } = r, { serverActions } = duel;
  Object.assign(serverActions, { refreshAsked: false, lastCommandId: -1 });
  serverActions.playedIds.clear();
  duel.commands.clearCommandsQueue();
  duel.client.send("server:game-state");
  await r.settle();
  r.asked.pop(); // the load itself
}

describe("a pass that was already so on this page, named by an undo", () => {
  const draw = (r: Room) => r.draw(), undo = (r: Room) => r.send("previous", {}), redo = (r: Room) => r.send("next", {});
  const to = (player: number) => (r: Room) => pass(r, player), back = (r: Room) => r.send("goto_command", { commandId: 6 });
  it.each<[string, ((r: Room) => void)[]]>([
    ["draw, pass, ok in the chat, pass, undo, redo, undo", [draw, to(1), (r) => ok(r, 1), to(1), undo, redo, undo]],
    ["draw, pass, redo, draw, jump back, draw, pass back, redo, undo, draw, undo", [draw, to(1), redo, draw, back, draw, to(0), redo, undo, draw, undo]],
  ])("%s: nothing is asked, and a page loaded then is right", async (_, steps) => {
    const r = await room();
    const quiet = () => { expect(r.asked).toHaveLength(1); expect(r.duel.onBoardDesync).not.toHaveBeenCalled(); };
    for (const step of steps) { step(r); await r.settle(); quiet(); }
    for (let i = 0; i < 2; i++) { await load(r); quiet(); expect(cards(r.duel.ygo)).toBe(cards(r.core)); }
  });
});

it("2,000 random duels: nobody is told, and nothing is asked unless the core really refused a move", async () => {
  const asked: number[] = [];
  let refusedIn = 0, notices = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    let s = seed * 7919, refused = false;
    const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    vi.spyOn(crypto, "getRandomValues").mockImplementation((out: any) => { for (let i = 0; i < out.length; i++) out[i] = rnd(2147483647) * 2 + 1; return out; }); // the core's shuffle
    const r = await room({ hiddenInfo: seed % 2 === 1, spectator: seed % 8 > 5 });
    const { buildYGO } = r.duel, watch = () => {
      const { ygo } = r.duel, { exec } = ygo;
      ygo.exec = (command: any) => {
        let through = false;
        try { const result = exec.call(ygo, command); through = result.success; return result; }
        finally { if (!through && !(command.baseType === "PlayerPriorityCommand" && ygo.state.turnPriority === command.data.player)) refused = true; }
      };
    };
    r.duel.buildYGO = (...args: any[]) => { buildYGO.apply(r.duel, args); watch(); };
    watch();
    for (let i = 0; i < 25; i++) {
      const kind = rnd(13), player = rnd(2);
      if (kind < 3) r.draw(player);
      else if (kind === 3) { if (r.core.state.fields[0].hand[0]) r.summon(1 + rnd(5)); }
      else if (kind < 6) pass(r, player);
      else if (kind === 6) ok(r, player);
      else if (kind === 7) r.exec("ShuffleHandCommand", { player }, player);
      else if (kind < 10) r.send("previous", {});
      else if (kind === 10) r.send(rnd(2) ? "next" : "play", {});
      else if (kind === 11) { const all = r.core.commands.toArray(); r.send("goto_command", { commandId: all[rnd(all.length)].commandId }); }
      else if (rnd(3) === 0) await load(r);
      if (rnd(3) === 0) await vi.advanceTimersByTimeAsync(rnd(1500));
    }
    await r.settle();
    await load(r);
    if (refused) refusedIn++;
    else if (r.asked.length > 1) asked.push(seed);
    notices += r.duel.onBoardDesync.mock.calls.length;
  }
  if (process.env.OUT) (await import("node:fs")).appendFileSync(process.env.OUT, `refusedIn ${refusedIn}\n`);
  expect({ asked, notices }).toEqual({ asked: [], notices: 0 });
}, 100_000);
