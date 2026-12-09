import { describe, expect, it, vi } from "vitest";
import { OUT_OF_SYNC_REASON, YGOServerActions } from "./YGOServerActions";

function setup() {
  const sent: { eventName: string; data?: any }[] = [];
  const client: any = {
    send: (eventName: string, data?: any) => sent.push({ eventName, data }),
    onMessage: () => {},
    onDisconnect: () => {},
  };
  const registerCardData = vi.fn();
  const exec = vi.fn();
  const duel: any = {
    ygo: { state: { registerCardData }, peek: () => null, options: {} },
    commands: { exec, isRecovering: () => true },
    events: { dispatch: vi.fn() },
    onBoardDesync: vi.fn(),
  };
  const actions = new YGOServerActions(duel, client);
  return { actions, sent, registerCardData, exec };
}

describe("YGOServerActions — hidden information", () => {
  it("tells the player when the server refused a command", async () => {
    const { actions, exec } = setup();
    const dispatch = (actions as any).duel.events.dispatch;
    await actions.processServerCommand("server:exec-rejected", { reason: "Only the owner can reveal a hidden card" });
    expect(dispatch).toHaveBeenCalledWith("system-chat-message", { message: "Not allowed: Only the owner can reveal a hidden card" });
    expect(exec).not.toHaveBeenCalled();
  });

  it("an out-of-sync refusal shows its reason and offers the board resync once (item 107)", async () => {
    const { actions, exec } = setup();
    const duel = (actions as any).duel;
    for (let i = 0; i < 3; i++) {
      await actions.processServerCommand("server:exec-rejected", { reason: OUT_OF_SYNC_REASON });
    }
    expect(duel.events.dispatch).toHaveBeenCalledWith("system-chat-message", { message: OUT_OF_SYNC_REASON });
    expect(duel.events.dispatch).not.toHaveBeenCalledWith("system-chat-message", { message: `Not allowed: ${OUT_OF_SYNC_REASON}` });
    expect(duel.onBoardDesync).toHaveBeenCalledTimes(1);
    expect(duel.onBoardDesync.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(exec).not.toHaveBeenCalled();
  });

  it("other refusals don't resync the board", async () => {
    const { actions } = setup();
    const duel = (actions as any).duel;
    await actions.processServerCommand("server:exec-rejected", { reason: "You attack with your own monster only" });
    await actions.processServerCommand("server:exec-rejected", {});
    expect(duel.onBoardDesync).not.toHaveBeenCalled();
    expect(duel.events.dispatch).toHaveBeenCalledWith("system-chat-message", { message: "Not allowed: That action isn't allowed" });
  });

  it("matches ygo-core's out-of-sync reason text", async () => {
    // The text ygo-core sends (OUT_OF_SYNC_REASON in server/hidden-info-client.ts).
    expect(OUT_OF_SYNC_REASON).toBe("Your board is out of sync with the server: reload the duel");
  });

  it("registers the card data a command reveals before queuing it", async () => {
    const { actions, registerCardData, exec } = setup();
    const cards = [{ id: 25550531, name: "Purrely" }];
    await actions.processServerCommand("server:exec", {
      type: "ygo:commands:exec",
      data: {
        command: { type: "ChatCommand", data: { username: "a", message: "hi" }, commandId: 3, timestamp: 1 },
        cards,
      },
    });
    expect(registerCardData).toHaveBeenCalledWith(cards);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("asks the server for the full replay and resolves with it", async () => {
    const { actions, sent } = setup();
    const pending = actions.server.requestReplay();
    expect(sent.map(m => m.eventName)).toContain("server:replay");
    await actions.processServerCommand("server:replay", { replay: { players: [] } });
    await expect(pending).resolves.toEqual({ players: [] });
  });

  it("rejects when the server keeps the replay (match not over)", async () => {
    const { actions } = setup();
    const pending = actions.server.requestReplay();
    await actions.processServerCommand("server:replay", { error: "The duel is not over yet" });
    await expect(pending).rejects.toThrow("The duel is not over yet");
  });
});
