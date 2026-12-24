import { vi } from "vitest";
import { YGOClientType } from "ygo-core";
import { YGOPerspective } from "../../core/YGOPerspective";
import { YGOAssistController } from "../../core/YGOAssistController";
import { EventBus } from "../../scripts/event-bus";

export type Bus = EventBus<Record<string, (...args: never[]) => void>>;

/** The options of your own turn with nothing to play. */
export const idle = { available: true, pending: "idle", options: { summonable: [], spSummon: [], reposition: [], mset: [], sset: [], activatable: [], toBattle: false, toEnd: true } };
export const zone = { available: true, pending: "prompt", prompt: { player: 0, msg: 18, kind: "place", count: 1, flag: 0xffffffff & ~(1 << 2) & ~(1 << 3) } };

/** A fake duel the options panel can be mounted on: `answer` is what the engine offers now, `send` gets what goes to the server. */
export function panelDuel({ answer, send = () => undefined, options = {} }: { answer: () => unknown; send?: (event: string, data: unknown) => void; options?: Record<string, unknown> }) {
  const perspective = new YGOPerspective();
  perspective.set({ playerIndex: 0, otherPlayerIndex: 1, playerPOV: 0 });
  const events: Bus = new EventBus();
  const assist = { query: vi.fn(async () => answer()), choose: vi.fn(async () => ({ ok: true })) };
  const assistController = new YGOAssistController({ events, assist } as never);
  const field = { hand: [], monsterZone: [], spellTrapZone: [], graveyard: [], banishedZone: [], extraDeck: [], mainDeck: [] };
  const coach = { available: false, enabled: false, preview: { status: "idle" } };
  const duel = {
    coachController: { getState: () => coach, subscribe: () => () => undefined },
    perspective, events, assist, assistController,
    client: { type: YGOClientType.PLAYER },
    config: { gameMode: "DUEL", options: {} },
    isGameActive: true,
    commands: { isBusy: () => false, isPlaying: () => false, isProcessing: () => false, events: new EventBus() },
    settings: { getConfigFromPath: () => undefined, setConfigFromPath: vi.fn(), events: new EventBus() },
    actionManager: { clearAction: vi.fn(), isIdle: () => true, onIdle: () => () => undefined },
    gameController: { getComponent: () => undefined },
    globalHotKeysManager: { on: () => () => undefined },
    logger: { warn: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() },
    fields: [],
    serverActions: { room: { id: () => "r1", send: (event: string, data: unknown) => { send(event, data); return true; } } },
    ygo: { options: { assistedMode: true, ...options }, events: new EventBus(), duelLog: { logs: [] }, state: { turn: 3, turnPlayer: 0, turnPriority: 0, phase: "Main Phase 1", chain: [{ link: 1, id: 99 }], fields: [field, field], getCardData: () => undefined }, getField: () => field },
  };
  return { duel, events, assist, assistController };
}
