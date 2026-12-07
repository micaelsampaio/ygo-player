/**
 * A live bot duel against a LOCAL socket server (perf/local-socket.cts), for duel-perf.mjs.
 * window.__start({ deck, botDeck, assistedMode }) creates the duel and connects the player.
 * Never point it at a prod server.
 */
import { io } from "socket.io-client";
import { registerYGOWebComponents } from "../../src/YGOPlayer/web";
import "../../src/YGOPlayer/style/style.css";
import { YGOSocketClient } from "../src/scripts/ygo-client";

registerYGOWebComponents();
const q = new URLSearchParams(location.search);
const SOCKET = q.get("socket") || "http://127.0.0.1:3013";
const CDN = q.get("cdn") || "http://127.0.0.1:8093";
const w = window as unknown as Record<string, unknown>;
const socket = io(SOCKET, { transports: ["websocket"] });
w.__socket = socket;

w.__start = async (opts: { deck: unknown; botDeck: unknown; assistedMode?: boolean; lp?: number }) => {
  await new Promise<void>((r) => (socket.connected ? r() : socket.once("connect", () => r())));
  const ack = await socket.timeout(30000).emitWithAck("room:create-bot-duel", {
    deck: opts.deck, botDeck: opts.botDeck, assistedMode: opts.assistedMode ?? true, difficulty: "strong", ...(opts.lp ? { lp: opts.lp } : {}),
  });
  if (ack?.error) throw new Error(ack.error);
  const roomId = ack.room?.id ?? ack.id;
  w.__roomId = roomId;
  const ygo = document.querySelector("ygo-player") as unknown as { connectToServer(p: unknown): void };
  const client = new YGOSocketClient(socket as never, "Player", 1 as never);
  let cards: Array<{ id: number }> | null = null;
  ygo.connectToServer({
    client, cdnUrl: CDN,
    actions: { fetchCardsById: async (ids: number[]) => { cards ??= await (await fetch(`${CDN}/cards.json`)).json(); const set = new Set(ids); return (Array.isArray(cards) ? cards : (cards as unknown as { data: Array<{ id: number }> }).data).filter((c) => set.has(c.id)); } },
    assist: {
      query: () => socket.emitWithAck("duel:assist:query", { roomId }),
      choose: (a: Record<string, unknown>) => socket.emitWithAck("duel:assist:choose", { roomId, ...a }),
      review: () => socket.emitWithAck("duel:bot:review", { roomId }),
      leaveFeedback: () => {}, rate: () => {}, flag: () => {},
    },
    endGameActions: [],
  });
  return { roomId };
};
