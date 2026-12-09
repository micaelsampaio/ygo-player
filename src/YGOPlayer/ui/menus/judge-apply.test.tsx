import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType } from "ygo-core";
import { isServerBotDuel, JUDGE_APPLY_STORAGE_KEY, readJudgeApply, storedJudgeApply, storeJudgeApply } from "./judge-apply";
import { GameSettingsDialog } from "./game-settings/components/game-settings";
import { YGOPlayerSettingsAdapter } from "../../core/YGOPlayerSettings";
import type { YGODuel } from "../../core/YGODuel";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    key: () => null,
    length: 0,
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("Judge applies the rules automatically", () => {
  it("is on unless this device stored off; nothing is stored while on", () => {
    const s = memoryStorage();
    expect(storedJudgeApply(s)).toBe(true);
    storeJudgeApply(false, s);
    expect(s.data.get(JUDGE_APPLY_STORAGE_KEY)).toBe("off");
    expect(storedJudgeApply(s)).toBe(false);
    storeJudgeApply(true, s);
    expect(s.data.size).toBe(0);
    expect(storedJudgeApply({ getItem: () => { throw new Error("blocked"); } })).toBe(true);
  });

  it("reads the server's value: missing = on", () => {
    expect(readJudgeApply({ preferences: {} })).toBe(true);
    expect(readJudgeApply({ preferences: { judgeApply: false } })).toBe(false);
    expect(readJudgeApply({ preferences: { judgeApply: true, chainStops: "auto" } })).toBe(true);
    expect(readJudgeApply(null)).toBeUndefined();
  });

  it("only in a player's server bot duel", () => {
    const player = { type: YGOClientType.PLAYER };
    const server = { room: { send: () => {} } };
    expect(isServerBotDuel({ ygo: { options: { botDuel: true } }, serverActions: server, client: player }, YGOClientType.PLAYER)).toBe(true);
    expect(isServerBotDuel({ ygo: { options: { botDuel: true } }, serverActions: null, client: player }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: {} }, serverActions: server, client: player }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: { botDuel: true } }, serverActions: server, client: { type: YGOClientType.SPECTATOR } }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: { botDuel: true } }, serverActions: server, client: player, config: { gameMode: "REPLAY" } }, YGOClientType.PLAYER)).toBe(false);
  });

  it("the in-duel settings show the toggle in a server bot duel only", () => {
    vi.stubGlobal("localStorage", memoryStorage({ [JUDGE_APPLY_STORAGE_KEY]: "off" }));
    const duel = (botDuel: boolean) => ({
      settings: new YGOPlayerSettingsAdapter({ autoSave: false }),
      ygo: { options: botDuel ? { botDuel: true } : {} },
      client: { type: YGOClientType.PLAYER },
      config: {},
      serverActions: { room: { send: () => {} } },
      events: { on: () => {}, off: () => {}, dispatch: () => {} },
      coachController: {},
    }) as unknown as YGODuel;
    const bot = renderToStaticMarkup(<GameSettingsDialog duel={duel(true)} />);
    expect(bot).toContain("Judge applies the rules automatically");
    expect(bot).toMatch(/id="ygo-setting-judge-apply"(?![^>]*checked)/);
    expect(renderToStaticMarkup(<GameSettingsDialog duel={duel(false)} />)).not.toContain("Judge applies the rules automatically");
  });
});
