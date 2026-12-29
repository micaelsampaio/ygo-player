import { afterEach, describe, expect, it, vi } from "vitest";
import { YGOServerActions } from "./YGOServerActions";

function setup({ recovering = true } = {}) {
  const client: any = { send: vi.fn(), onMessage: () => {}, onDisconnect: () => {} };
  const commands = {
    exec: vi.fn(),
    isRecovering: () => recovering,
    previousCommand: vi.fn(),
    nextCommand: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    goToCommand: vi.fn(),
  };
  const dispatch = vi.fn();
  const duel: any = {
    ygo: { state: { registerCardData: vi.fn() }, peek: () => null, hasNextCommand: () => true, options: {} },
    commands,
    events: { dispatch },
  };
  const actions = new YGOServerActions(duel, client);
  return { actions, commands, dispatch };
}

describe("YGOServerActions — server:exec payloads", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ["ygo:commands:previous", "previousCommand"],
    ["ygo:commands:next", "nextCommand"],
    ["ygo:commands:play", "play"],
    ["ygo:commands:goto_command", "goToCommand"],
  ] as const)("%s moves the timeline with its commandId", async (type, method) => {
    const { actions, commands } = setup();
    await actions.processServerCommand("server:exec", { type, data: { commandId: 7 } });
    expect(commands[method]).toHaveBeenCalledWith({ commandId: 7 });
    expect(commands.exec).not.toHaveBeenCalled();
  });

  it("ygo:commands:pause stops the playing", async () => {
    const { actions, commands } = setup();
    await actions.processServerCommand("server:exec", { type: "ygo:commands:pause", data: { commandId: 7 } });
    expect(commands.pause).toHaveBeenCalledWith();
  });

  it("queues an executed command with its id and timestamp", async () => {
    const { actions, commands } = setup();
    await actions.processServerCommand("server:exec", {
      type: "ygo:commands:exec",
      data: { command: { type: "ChatCommand", data: { username: "a", message: "hi" }, commandId: 3, timestamp: 11 } },
    });
    expect(commands.exec).toHaveBeenCalledTimes(1);
    const queued = commands.exec.mock.calls[0][0];
    expect(queued.command.commandId).toBe(3);
    expect(queued.command.timestamp).toBe(11);
  });

  // A saved replay sends it once its page is ready (live); in the moves a page is opened with, the duel already runs.
  it.each([["live: starts playback", false, 1], ["among the moves caught up: plays nothing", true, 0]] as const)("ygo:replay:start flags the UI config; %s", async (_, recovering, plays) => {
    vi.useFakeTimers();
    const { actions, dispatch } = setup({ recovering });
    const play = vi.spyOn(actions.controls, "play").mockImplementation(() => {});
    (actions as any).duel.serverActions = actions;
    await actions.processServerCommand("server:exec", { type: "ygo:replay:start", data: {} });
    expect(dispatch).toHaveBeenCalledWith("update-game-ui-config", { startReplay: true });
    vi.advanceTimersByTime(3000);
    expect(play).toHaveBeenCalledTimes(plays);
  });

  it("remembers an undo it asked for until the server moves the timeline", async () => {
    vi.useFakeTimers();
    const { actions } = setup();
    (actions as any).duel.ygo.hasPrevCommand = () => true;
    actions.controls.previousCommand();
    expect(actions.undoAskedAt).toBe(Date.now());
    await actions.processServerCommand("server:exec", { type: "ygo:commands:goto_command", data: { commandId: 1 } });
    vi.advanceTimersByTime(1);
    expect(actions.undoAskedAt).toBe(0);
  });

  it("ignores unknown payload types", async () => {
    const { actions, commands, dispatch } = setup();
    await actions.processServerCommand("server:exec", { type: "ygo:unknown", data: {} });
    Object.values(commands).forEach((fn) => typeof fn === "function" && "mock" in fn && expect(fn).not.toHaveBeenCalled());
    expect(dispatch).not.toHaveBeenCalled();
  });
});
