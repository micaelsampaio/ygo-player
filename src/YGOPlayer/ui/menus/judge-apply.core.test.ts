import { describe, expect, it } from "vitest";
import { YGOClientType, YGOCore } from "ygo-core";
import { isServerBotDuel } from "./judge-apply";

/**
 * Socket item 89b, staff rollout (2026-12-11): the server sent options.judgeReconcile, but the
 * client's YGOCore dropped options it did not know, so the "Judge applies the rules automatically"
 * setting never showed. This goes through the real YGOCore the duel builds from the server's props.
 */
const duelWith = (options: Record<string, unknown>, type = YGOClientType.PLAYER) => ({
  ygo: new YGOCore({ players: [{ name: "p0", mainDeck: [], extraDeck: [] }, { name: "Bot", mainDeck: [], extraDeck: [] }], options } as never),
  serverActions: { room: { send() {} } },
  client: { type },
  config: { gameMode: "DUEL" },
});

describe("Judge setting: server options through ygo-core", () => {
  it("shows in a bot duel whose Judge reconcile is on", () => {
    expect(isServerBotDuel(duelWith({ botDuel: true, judgeReconcile: true, assistedMode: true }), YGOClientType.PLAYER)).toBe(true);
  });

  it("stays hidden when the server did not turn it on, and for a spectator", () => {
    expect(isServerBotDuel(duelWith({ botDuel: true }), YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel(duelWith({ botDuel: true, judgeReconcile: true }, YGOClientType.SPECTATOR), YGOClientType.PLAYER)).toBe(false);
  });
});
