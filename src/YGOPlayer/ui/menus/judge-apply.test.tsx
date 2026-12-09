import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType } from "ygo-core";
import { isServerBotDuel, JUDGE_APPLY_STORAGE_KEY, readJudgeApply, storedJudgeApply, storeJudgeApply, useJudgeApply } from "./judge-apply";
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

  it("only in a player's server bot duel whose server has the reconcile on", () => {
    const player = { type: YGOClientType.PLAYER };
    const server = { room: { send: () => {} } };
    const on = { botDuel: true, judgeReconcile: true };
    expect(isServerBotDuel({ ygo: { options: on }, serverActions: server, client: player }, YGOClientType.PLAYER)).toBe(true);
    // The server's BOT_RECONCILE off (before rollout): hidden.
    expect(isServerBotDuel({ ygo: { options: { botDuel: true } }, serverActions: server, client: player }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: on }, serverActions: null, client: player }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: { judgeReconcile: true } }, serverActions: server, client: player }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: on }, serverActions: server, client: { type: YGOClientType.SPECTATOR } }, YGOClientType.PLAYER)).toBe(false);
    expect(isServerBotDuel({ ygo: { options: on }, serverActions: server, client: player, config: { gameMode: "REPLAY" } }, YGOClientType.PLAYER)).toBe(false);
  });

  it("the in-duel settings show the toggle only with the server's reconcile on", () => {
    vi.stubGlobal("localStorage", memoryStorage({ [JUDGE_APPLY_STORAGE_KEY]: "off" }));
    const duel = (botDuel: boolean, judgeReconcile = true) => ({
      settings: new YGOPlayerSettingsAdapter({ autoSave: false }),
      ygo: { options: botDuel ? { botDuel: true, ...(judgeReconcile ? { judgeReconcile: true } : {}) } : {} },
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
    expect(renderToStaticMarkup(<GameSettingsDialog duel={duel(true, false)} />)).not.toContain("Judge applies the rules automatically");
  });

  it("toggling tells the server, this device and (signed in) the account; a guest's stays local", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    const sent: unknown[] = [];
    const saved: boolean[] = [];
    const host = (signedIn: boolean) => ({
      ygo: { options: { botDuel: true, judgeReconcile: true } },
      serverActions: { room: { send: (_e: string, d: unknown) => { sent.push(d); } } },
      events: { on: () => {}, off: () => {} },
      assist: signedIn ? { setJudgeApply: async (on: boolean) => { saved.push(on); } } : {},
    }) as unknown as YGODuel;
    let setter: ((on: boolean) => void) | undefined;
    function Probe({ duel }: { duel: YGODuel }) {
      const [, set] = useJudgeApply(duel, false);
      setter = set;
      return null;
    }
    renderToStaticMarkup(<Probe duel={host(true)} />);
    setter!(false);
    await Promise.resolve();
    expect(sent).toEqual([{ judgeApply: false }]);
    expect(storage.data.get(JUDGE_APPLY_STORAGE_KEY)).toBe("off");
    expect(saved).toEqual([false]);
    renderToStaticMarkup(<Probe duel={host(false)} />);
    setter!(true);
    await Promise.resolve();
    expect(sent).toEqual([{ judgeApply: false }, { judgeApply: true }]);
    expect(storage.data.has(JUDGE_APPLY_STORAGE_KEY)).toBe(false);
    expect(saved).toEqual([false]);
  });
});
