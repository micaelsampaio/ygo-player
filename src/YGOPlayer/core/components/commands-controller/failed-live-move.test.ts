/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** A move of the server that fails here as it plays: the page asks for the duel at once, with the messages a real YGOGameServer sends. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../duel-events", async () => {
  const { YGOCommandHandler } = await import("../YGOCommandHandler");
  class LogHandler extends YGOCommandHandler {
    constructor(private props: any) { super(props.event.type === "Admit Defeat" ? "admit_defeat_command" : props.event.type); }
    start() { setTimeout(() => this.props.onCompleted(), 300); }
    finish() { }
  }
  return { getDuelEventHandler: () => LogHandler };
});

import { FAILED_MOVE_GAP_MS, RESUME_TIMEOUT_MS } from "../../YGOServerActions";
import { board, room, same, type Room } from "./real-server-room.test-helper";

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => { }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

const told = (r: Room) => r.duel.onBoardDesync.mock.calls.length;
const fails = (r: Room, how: "throws" | "refuses" = "refuses") => { r.failLive("NormalSummonCommand", how); r.summon(1); };

describe("a move of the server that fails here as it plays", () => {
  it.each((["throws", "refuses"] as const).flatMap((how) => [{}, { hiddenInfo: true }, { spectator: true }].map((o) => [how, JSON.stringify(o), o] as const)))(
    "%s %s: the board is the server's within a second, without a notice", async (how, _, options) => {
      const r = await room(options);
      r.draw();
      await r.settle();
      fails(r, how);
      await vi.advanceTimersByTimeAsync(1000);
      expect(r.duel.ygo.peek().commandId).toBe(r.core.peek().commandId);
      if (!("hiddenInfo" in options)) same(r);
      expect(r.asked).toHaveLength(2); // the page load, and this
      expect(told(r)).toBe(0);
      r.draw();
      await r.settle();
      expect(r.duel.ygo.peek().commandId).toBe(r.core.peek().commandId);
      expect(r.asked).toHaveLength(2);
    });

  it("several at once, and moves after them: one question", async () => {
    const r = await room();
    r.failLive("DrawFromDeckCommand", "refuses", true);
    r.draw(); r.draw(); r.draw(); r.summon(2);
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2);
  });

  it("among moves a click on undo hurried along", async () => {
    const r = await room();
    r.draw(); r.draw();
    fails(r);
    r.draw(); r.send("previous", {});
    await vi.advanceTimersByTimeAsync(1000);
    same(r);
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBe(0);
  });

  it("undone moves still in its list are not played again", async () => {
    const r = await room({ answer: false });
    r.draw(); r.draw(); r.send("previous", {});
    await r.settle();
    const play = r.duel.serverActions.controls.play = vi.fn();
    fails(r);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.duel.ygo.hasNextCommand()).toBe(true);
    expect(play).not.toHaveBeenCalled();
  });

  it("a page on which every such move fails, but not in the answer: asks at most once in the gap, and ends right", async () => {
    const r = await room();
    const { buildYGO } = r.duel;
    const spoil = () => { const { exec } = r.duel.ygo; r.duel.ygo.exec = function (c: any) { return r.duel.commands.isRecovering() || c.baseType !== "DrawFromDeckCommand" ? exec.call(this, c) : { command: c, success: false }; }; };
    r.duel.buildYGO = (...args: any[]) => { buildYGO.apply(r.duel, args); spoil(); };
    spoil();
    for (let i = 0; i < 20; i++) { r.draw(); await vi.advanceTimersByTimeAsync(1000); }
    await r.settle();
    same(r);
    const gaps = r.asked.slice(2).map((at, i) => at - r.asked[i + 1]);
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(FAILED_MOVE_GAP_MS);
    expect(told(r)).toBe(0);
  });

  it("one that fails in the answer too: the notice, and no more questions", async () => {
    const r = await room();
    const { buildYGO } = r.duel;
    r.duel.buildYGO = (...args: any[]) => { buildYGO.apply(r.duel, args); r.failLive("NormalSummonCommand", "refuses", true); };
    fails(r);
    await r.settle();
    r.summon(2);
    await r.settle();
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBeGreaterThan(0);
  });

  it("no answer: the notice", async () => {
    const r = await room({ answer: false });
    fails(r);
    await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS + 1000);
    expect(told(r)).toBe(1);
  });

  it("while the line is down: asks once it is back", async () => {
    const r = await room();
    r.draw(); fails(r);
    let answer: (v: object) => void = () => { };
    r.duel.assist = { onReconnect: () => () => { }, resume: () => new Promise((done) => { answer = done; }) };
    r.duel.serverActions.onConnectionDropped();
    const resumed = r.duel.serverActions.resumeAfterReconnect();
    await vi.advanceTimersByTimeAsync(3000);
    expect(r.asked).toHaveLength(1);
    answer({ success: true, commands: [] });
    await resumed;
    await r.settle();
    expect(r.asked).toHaveLength(2);
    same(r);
    expect(told(r)).toBe(0);
  });

  it("just before the defeat: the result shows, nothing is asked", async () => {
    const r = await room();
    fails(r);
    r.exec("AdmitDefeatCommand", { player: 0 });
    await vi.advanceTimersByTimeAsync(100);
    expect(r.asked).toHaveLength(1);
    expect(told(r)).toBe(0);
  });

  it("the defeat comes before the answer: the result shows, without the notice", async () => {
    const r = await room({ answer: false });
    fails(r);
    await vi.advanceTimersByTimeAsync(100);
    r.exec("AdmitDefeatCommand", { player: 0 });
    r.late[0]();
    await r.settle();
    expect(told(r)).toBe(0);
  });

  it("the duel ends and no answer comes: no notice over the result", async () => {
    const r = await room({ answer: false });
    fails(r);
    await vi.advanceTimersByTimeAsync(100);
    r.duel.isGameActive = false;
    await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS + 1000);
    expect(told(r)).toBe(0);
    r.failLive("NormalSummonCommand", "refuses"); // one more, after the end
    r.summon(2);
    await r.settle();
    expect(told(r)).toBe(0);
  });

  it.each([["ended", { isGameActive: false }], ["is gone on the server", { connectionLost: true }]])("a question still to be sent when the duel %s is not", async (_, now) => {
    const r = await room();
    fails(r);
    await vi.advanceTimersByTimeAsync(2000);
    expect(r.asked).toHaveLength(2);
    r.failLive("NormalSummonCommand", "refuses"); // within the gap: it waits
    r.summon(2);
    await vi.advanceTimersByTimeAsync(2000);
    Object.assign(r.duel, now);
    await r.settle();
    expect(r.asked).toHaveLength(2);
    expect(told(r)).toBe(0);
  });

  it("a step forward that fails", async () => {
    const r = await room();
    r.draw(); r.draw(); r.send("previous", {});
    await r.settle();
    const { redo } = r.duel.ygo;
    r.duel.ygo.redo = () => { r.duel.ygo.redo = redo; throw new Error("it can't"); };
    r.send("next", {});
    await r.settle();
    same(r);
    expect(r.asked).toHaveLength(2);
  });
});

describe("a pass the core refuses because priority is with that player already", () => {
  const cards = (r: Room) => [r.duel.ygo, r.core].map((core) => board(core).fields);
  const undo = (r: Room) => r.send("previous", {}), redo = (r: Room) => r.send("next", {});
  /** Two draws and the pass, undone and done again: the server now stands on the pass, which this page's list lacks. */
  async function onThePass() {
    const r = await room();
    r.draw(); r.draw();
    await r.settle();
    const player = 1 - r.core.state.turnPriority;
    r.duel.ygo.state.turnPriority = player; // as after a pass this page made by itself
    r.exec("PlayerPriorityCommand", { player }, 1 - player);
    undo(r); redo(r);
    await r.settle();
    const { commandId, baseType } = r.core.peek();
    expect(baseType).toBe("PlayerPriorityCommand");
    expect(r.duel.ygo.commands.indexOfById(commandId)).toBe(-1);
    return { r, commandId };
  }
  it.each<[string, (r: Room, commandId: number) => void]>([
    ["an undo of it", undo],
    ["a jump to it", (r, commandId) => { r.draw(); r.send("goto_command", { commandId }); }],
    ["a redo from it", (r) => { r.draw(); undo(r); redo(r); }],
    ["a play step from it", (r) => { r.draw(); undo(r); r.send("play", {}); }],
  ])("%s: the cards are the server's, and nothing is asked", async (_, go) => {
    const { r, commandId } = await onThePass();
    go(r, commandId);
    await r.settle();
    expect(cards(r)[0]).toEqual(cards(r)[1]);
    r.draw();
    await r.settle();
    expect(cards(r)[0]).toEqual(cards(r)[1]);
    expect(r.asked).toHaveLength(1);
    expect(told(r)).toBe(0);
  });
});

it("a pass that was already so, said with undone moves ahead: its place is after them, until a new move cuts them off", async () => {
  for (const cut of [false, true]) {
    const r = await room();
    const undo = () => r.send("previous", {}), redo = () => r.send("next", {});
    r.draw(); r.draw(); undo();
    await r.settle();
    const player = 1 - r.core.state.turnPriority;
    r.duel.ygo.state.turnPriority = player;
    r.exec("PlayerPriorityCommand", { player }, 1 - player);
    if (cut) { r.draw(1); undo(); undo(); redo(); } else redo();
    undo();
    await r.settle();
    const [page, server] = [r.duel.ygo, r.core].map((core) => board(core).fields);
    expect(page).toEqual(server);
    expect(r.asked).toHaveLength(1);
  }
});

it("the pass of a chat \"ok\" that was already so: its place is after the chat line", async () => {
  const r = await room();
  const undo = () => r.send("previous", {}), redo = () => r.send("next", {});
  r.draw(); r.draw();
  await r.settle();
  r.exec("PlayerPriorityCommand", { player: 1 });
  await r.settle();
  r.duel.ygo.state.turnPriority = 0; // as if this page had passed already
  r.exec("ChatCommand", { username: "p1", message: "ok" }, 1);
  undo(); redo(); undo();
  await r.settle();
  expect(r.core.commands.toArray().slice(-2).map((c: any) => c.baseType)).toEqual(["ChatCommand", "PlayerPriorityCommand"]);
  const [page, server] = [r.duel.ygo, r.core].map((core) => board(core).fields);
  expect(page).toEqual(server);
});

/** More by hand: DUELS=2000 npx vitest run failed-live-move. */
const DUELS = Number(process.env.DUELS) || 100;

it(`${DUELS} random duels in which moves fail: every one ends on the server's board`, async () => {
  const wrong: unknown[] = [];
  let failures = 0;
  for (let seed = 1; seed <= DUELS; seed++) {
    let s = seed * 7919;
    const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    const r = await room();
    const { buildYGO } = r.duel;
    const spoil = () => {
      const { exec } = r.duel.ygo;
      r.duel.ygo.exec = function (c: any) {
        if (r.duel.rebuilding || rnd(6)) return exec.call(this, c);
        failures++;
        if (rnd(2)) throw new Error("it can't");
        return { command: c, success: false };
      };
    };
    r.duel.buildYGO = (...args: any[]) => { buildYGO.apply(r.duel, args); spoil(); };
    spoil();
    let silent = false; // a step the server made without telling anybody (a jump that ends before the first move)
    for (let i = 0; i < 25; i++) {
      const kind = rnd(10), player = rnd(2);
      const heard = r.seen.length, at = r.core.peek()?.commandId;
      if (kind < 3) r.draw(player);
      else if (kind === 3) { if (r.core.state.fields[0].hand[0]) r.summon(1 + rnd(5)); }
      else if (kind < 6) r.exec("PlayerPriorityCommand", { player }, 1 - player);
      else if (kind < 8) r.send("previous", {});
      else if (kind === 8) r.send(rnd(2) ? "next" : "play", {});
      else { const all = r.core.commands.toArray().slice(6); if (all.length) r.send("goto_command", { commandId: all[rnd(all.length)].commandId }); }
      silent ||= r.seen.length === heard && r.core.peek()?.commandId !== at;
      if (rnd(3) === 0) await vi.advanceTimersByTimeAsync(rnd(1500));
    }
    if (silent) continue;
    await r.settle();
    const [page, server] = [board(r.duel.ygo), board(r.core)].map(({ at, turn, fields }) => JSON.stringify({ at, turn: turn.slice(0, 3), fields })); // not who has priority: a redo with only a pass ahead moves it on the server alone
    if (page !== server || told(r)) wrong.push({ seed, told: told(r), page: page.slice(0, 40), server: server.slice(0, 40) });
  }
  expect(failures).toBeGreaterThan(DUELS);
  expect(wrong).toEqual([]);
}, 100_000);
