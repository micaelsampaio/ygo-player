import { describe, expect, it, vi } from "vitest";
import { DUEL_GONE_MESSAGE, HOLD_LIMIT_MS, RESUME_TIMEOUT_MS, RESYNC_LIMIT_MS, YGOServerActions } from "./YGOServerActions";

const exec = (commandId: number) => ({ type: "ygo:commands:exec", data: { command: { type: "DuelPhaseCommand", data: { phase: "Standby" }, commandId, timestamp: commandId } } });

function setup(resume?: (lastCommandId: number) => Promise<unknown>) {
  let dropped = () => {};
  const reconnectHooks: Array<() => void> = [];
  const client: any = { send: vi.fn(), onMessage: () => {}, onDisconnect: (cb: () => void) => { dropped = cb; } };
  const commands = { exec: vi.fn(), isRecovering: () => true };
  const dispatch = vi.fn();
  const duel: any = {
    ygo: { state: { registerCardData: vi.fn() }, options: {} },
    commands,
    events: { dispatch },
    assist: resume ? { query: vi.fn(), choose: vi.fn(), resume: vi.fn(resume), onReconnect: (cb: () => void) => { reconnectHooks.push(cb); return () => reconnectHooks.splice(reconnectHooks.indexOf(cb), 1); } } : undefined,
    connectionLost: false,
  };
  return { actions: new YGOServerActions(duel, client), commands, dispatch, duel, disconnect: () => dropped(), reconnect: () => reconnectHooks.forEach((cb) => cb()), reconnectHooks };
}

const playedIds = (commands: { exec: ReturnType<typeof vi.fn> }) => commands.exec.mock.calls.map(([e]) => e.command.commandId);

describe("YGOServerActions — moves received", () => {
  it("counts each move the server sends, also one held during a resume", async () => {
    const { actions, disconnect } = setup(async () => ({ success: true, commands: [] }));
    await actions.processServerCommand("server:exec", exec(0));
    await actions.processServerCommand("server:exec", exec(1));
    expect(actions.movesReceived).toBe(2);
    disconnect();
    await actions.processServerCommand("server:exec", exec(2));
    expect(actions.movesReceived).toBe(3);
  });
});

describe("YGOServerActions — resuming after a reconnect", () => {
  it("asks from the newest command played before the drop and plays the missed ones, then the live ones, once and in order", async () => {
    let actions!: YGOServerActions;
    const resume = vi.fn(async (last: number) => {
      expect(last).toBe(4);
      // Live 8 comes while the ack is on its way: held, played after the missed ones.
      await actions.processServerCommand("server:exec", exec(8));
      return { success: true, commands: [exec(5), exec(6), exec(7)] };
    });
    const t = setup(resume);
    actions = t.actions;
    for (const id of [0, 1, 2, 3, 4]) await actions.processServerCommand("server:exec", exec(id));
    t.disconnect();
    // The new socket already got live 7 before the resume went out (rebound on connect): held, and
    // the resume still asks from 4, so 5 and 6 are not skipped.
    await actions.processServerCommand("server:exec", exec(7));
    expect(actions.resyncing).toBe(true);
    expect(await actions.resumeAfterReconnect()).toBe("resumed");
    expect(playedIds(t.commands)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(actions.resyncing).toBe(false);
    // The panel asks the engine for the options again.
    expect(t.dispatch).toHaveBeenCalledWith("assist-refresh", {});
    // A late duplicate plays nothing.
    await actions.processServerCommand("server:exec", exec(6));
    expect(playedIds(t.commands)).toHaveLength(9);
  });

  it("no resume came: the held live commands play after the hold limit", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(async () => ({ success: true, commands: [] }));
      await t.actions.processServerCommand("server:exec", exec(0));
      t.disconnect();
      await t.actions.processServerCommand("server:exec", exec(1));
      await t.actions.processServerCommand("server:exec", exec(2));
      expect(playedIds(t.commands)).toEqual([0]);
      await vi.advanceTimersByTimeAsync(HOLD_LIMIT_MS);
      expect(playedIds(t.commands)).toEqual([0, 1, 2]);
      expect(t.actions.resyncing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a resume whose ack never comes (a second drop): times out, plays the held commands, and the next reconnect resumes again", async () => {
    vi.useFakeTimers();
    try {
      let answer: ((v: unknown) => void) | null = null;
      const t = setup(() => new Promise((resolve) => { answer = resolve; }));
      await t.actions.processServerCommand("server:exec", exec(0));
      t.disconnect();
      const first = t.actions.resumeAfterReconnect();
      await t.actions.processServerCommand("server:exec", exec(1));
      await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS);
      expect(await first).toBe("failed");
      expect(playedIds(t.commands)).toEqual([0, 1]);
      expect(t.actions.resyncing).toBe(false);
      t.disconnect();
      const second = t.actions.resumeAfterReconnect();
      answer!({ success: true, commands: [exec(2)] });
      expect(await second).toBe("resumed");
      expect(playedIds(t.commands)).toEqual([0, 1, 2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a second drop before the answer: the gap is kept, and the next reconnect plays all of it in order", async () => {
    const answers: Array<{ resolve: (v: unknown) => void; reject: (v: unknown) => void }> = [];
    const t = setup(() => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }));
    await t.actions.processServerCommand("server:exec", exec(0));
    t.disconnect();
    t.reconnect();
    // Live 3 on the second socket; 1 and 2 were missed.
    await t.actions.processServerCommand("server:exec", exec(3));
    t.disconnect();
    answers[0].reject({ error: "The connection was lost before the server answered." });
    await Promise.resolve();
    await Promise.resolve();
    expect(playedIds(t.commands)).toEqual([0]);
    t.reconnect();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(t.duel.assist.resume).toHaveBeenLastCalledWith(0);
    answers[1].resolve({ success: true, commands: [exec(1), exec(2), exec(3), exec(4)] });
    await vi.waitFor(() => expect(playedIds(t.commands)).toEqual([0, 1, 2, 3, 4]));
    expect(t.actions.resyncing).toBe(false);
  });

  it("back again while the first resume still waits: it is asked a second time", async () => {
    const answers: Array<(v: unknown) => void> = [];
    const t = setup(() => new Promise((_resolve, reject) => { answers.push(reject); }));
    await t.actions.processServerCommand("server:exec", exec(0));
    t.disconnect();
    t.reconnect();
    t.disconnect();
    t.reconnect();
    expect(answers).toHaveLength(1);
    answers[0]({ error: "timeout" });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
  });

  it("the drop takes the host's reconnect hook (bound after mount): the reconnect resumes, once, from the drop", async () => {
    const t = setup(async () => ({ success: true, commands: [exec(1)] }));
    await t.actions.processServerCommand("server:exec", exec(0));
    expect(t.reconnectHooks).toHaveLength(0);
    t.disconnect();
    t.disconnect();
    expect(t.reconnectHooks).toHaveLength(1);
    t.reconnect();
    await vi.waitFor(() => expect(playedIds(t.commands)).toEqual([0, 1]));
    expect(t.duel.assist.resume).toHaveBeenCalledWith(0);
    expect(t.actions.resyncing).toBe(false);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    t.actions.onDestroy();
    vi.unstubAllGlobals();
    expect(t.reconnectHooks).toHaveLength(0);
  });

  it("no reconnect within the limit: the duel stops holding (and blocking)", async () => {
    vi.useFakeTimers();
    try {
      const t = setup(async () => ({ success: true, commands: [] }));
      t.disconnect();
      expect(t.actions.resyncing).toBe(true);
      await vi.advanceTimersByTimeAsync(RESYNC_LIMIT_MS);
      expect(t.actions.resyncing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a refused resume still plays the live commands it held", async () => {
    const t = setup(() => Promise.reject({ success: false, error: "rate limit" }));
    await t.actions.processServerCommand("server:exec", exec(0));
    t.disconnect();
    await t.actions.processServerCommand("server:exec", exec(1));
    expect(await t.actions.resumeAfterReconnect()).toBe("failed");
    expect(playedIds(t.commands)).toEqual([0, 1]);
  });

  it("the server no longer has the duel: the player is told and the duel stops", async () => {
    // kaibaNet.emitEvent rejects with the ack when it carries an error.
    const t = setup(() => Promise.reject({ success: false, error: "Room not found", gone: true }));
    expect(await t.actions.resumeAfterReconnect()).toBe("gone");
    expect(t.duel.connectionLost).toBe(true);
    expect(t.dispatch).toHaveBeenCalledWith("system-chat-message", { message: DUEL_GONE_MESSAGE });
    expect(t.commands.exec).not.toHaveBeenCalled();
  });

  it("any other refusal, or a host without resume: nothing played", async () => {
    const refused = setup(() => Promise.reject({ success: false, error: "not a player" }));
    expect(await refused.actions.resumeAfterReconnect()).toBe("failed");
    expect(refused.duel.connectionLost).toBe(false);
    expect(await setup().actions.resumeAfterReconnect()).toBe("failed");
  });
});

describe("YGOServerActions — undo, redo, play and jumps while a reconnect is caught up", () => {
  const step = (type: string, commandId: number, place?: number) => ({ type: `ygo:commands:${type}`, data: { commandId, ...(place === undefined ? {} : { command: { commandId: place } }) } });

  /** The board's side: what it is told, in order. */
  function board(resume: () => Promise<unknown>) {
    const t = setup(resume);
    const told: string[] = [];
    Object.assign(t.commands, {
      exec: (e: any) => told.push(`${e.command.commandId}`),
      previousCommand: ({ commandId }: any) => told.push(`undo ${commandId}`),
      nextCommand: ({ commandId }: any) => told.push(`redo ${commandId}`),
      play: ({ commandId }: any) => told.push(`play ${commandId}`),
      goToCommand: ({ commandId }: any) => told.push(`jump ${commandId}`),
      pause: () => told.push("pause"),
    });
    const server = (...messages: unknown[]) => Promise.all(messages.map((m) => t.actions.processServerCommand("server:exec", m)));
    return { ...t, told, server };
  }

  it("wait for the answer; one that is among the missed ones plays once, at its place", async () => {
    const t = board(async () => {
      await t.server(exec(4), step("previous", 4), step("goto_command", 1));
      expect(t.told).toEqual(["0", "1", "2"]);
      return { success: true, commands: [step("previous", 2, 2.5), exec(3), exec(4), step("previous", 4, 4.5), step("goto_command", 1, 4.5)] };
    });
    await t.server(exec(0), exec(1), exec(2));
    t.disconnect();
    expect(await t.actions.resumeAfterReconnect()).toBe("resumed");
    expect(t.told).toEqual(["0", "1", "2", "undo 2", "3", "4", "undo 4", "jump 1"]);
    await t.server(step("next", 1));
    expect(t.told.at(-1)).toBe("redo 1");
  });

  it("an answer with moves only: the held ones play between the moves they came between", async () => {
    const t = board(async () => {
      await t.server(step("previous", 2), step("play", 1), exec(4), exec(3), step("goto_command", 0));
      return { success: true, commands: [exec(1), exec(2), exec(4), exec(3)] };
    });
    await t.server(exec(0));
    t.disconnect();
    await t.actions.resumeAfterReconnect();
    expect(t.told).toEqual(["0", "1", "2", "undo 2", "play 1", "3", "4", "jump 0"]);
  });

  it.each([
    ["moves only", [exec(1), exec(2), exec(3)]],
    ["steps too, but never a pause", [exec(1), exec(2), step("previous", 2, 2.5), exec(3)]],
  ])("a pause waits for the missed moves as well, and is not lost: the answer has %s", async (_, commands) => {
    const t = board(async () => {
      await t.server(step("pause", 2), exec(3));
      expect(t.told).toEqual(["0"]);
      return { success: true, commands };
    });
    await t.server(exec(0));
    t.disconnect();
    await t.actions.resumeAfterReconnect();
    expect(t.told.filter((e) => e !== "undo 2")).toEqual(["0", "1", "2", "pause", "3"]);
  });

  it("no resume came: they play with the held moves after the hold limit", async () => {
    vi.useFakeTimers();
    try {
      const t = board(async () => ({ success: true, commands: [] }));
      await t.server(exec(0), exec(1));
      t.disconnect();
      await t.server(step("previous", 1), exec(2), step("previous", 2));
      expect(t.told).toEqual(["0", "1"]);
      expect(t.dispatch).not.toHaveBeenCalledWith("assist-refresh", {});
      await vi.advanceTimersByTimeAsync(HOLD_LIMIT_MS + 1);
      expect(t.told).toEqual(["0", "1", "undo 1", "2", "undo 2"]);
      expect(t.dispatch).toHaveBeenCalledWith("assist-refresh", {});
    } finally {
      vi.useRealTimers();
    }
  });
});
