/**
 * A local ygo-socket-server for the perf spec: the API's bot-duel spec is built here
 * (no API, no signing). Run from a ygo-socket-server checkout:
 *   SOCKET_SERVER_SRC=<checkout>/src node -r <checkout>/node_modules/ts-node/register local-socket.cts
 *   (.cts: __tests__/package.json is "type": "module", so a .ts here would load as ESM, without require)
 * with PORT=3013, the ocgcore env (OCGCORE_PATH, OCGCORE_SCRIPTS_PATH, OCGCORE_CARDS_JSON),
 * CARDS_CDN_URL pointing at a local card CDN whose cards.json knows the decks' cards
 * (ygo-socket-server's src/config/cards.json; ygo-data's copy is older), JUDGE_ENABLED=true (else
 * "Bot duels are not available right now"), TS_NODE_PROJECT=<checkout>/tsconfig.json, TS_NODE_TRANSPILE_ONLY=1,
 * TS_NODE_PREFER_TS_EXTS=true
 * (else ts-node loads effectStrings.json for effectStrings.ts), and GUEST_BOT_DUELS_PER_HOUR raised.
 * Local only: never prod.
 */
const SRC = process.env.SOCKET_SERVER_SRC;
if (!SRC) throw new Error("SOCKET_SERVER_SRC is required");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { setDuelSpecSource } = require(`${SRC}/duel/specs`);
let n = 0;
setDuelSpecSource(async (kind: string, req: any) => {
  if (kind !== "bot") return { failed: `local stub: no ${kind} specs` };
  const deck = (d: any) => ({ main: d.mainDeck, extra: d.extraDeck, side: d.sideDeck ?? [] });
  return {
    spec: {
      v: 1, id: `perf-${++n}`, kind: "bot",
      start: { seats: [{ kind: "shuffled", deck: deck(req.deck) }, req.botDeck ? { kind: "shuffled", deck: deck(req.botDeck) } : { kind: "fixture" }], firstPlayer: process.env.HUMAN_FIRST ? 0 : "random" },
      seats: [
        { type: "human", userId: req.player?.userId ?? null, username: req.player?.username, guest: !!req.player?.guest },
        { type: "bot", name: "Bot", difficulty: req.difficulty ?? "strong", respond: "model", prompts: "live" },
      ],
      rules: { control: req.assistedMode ? "assisted" : "engine", preset: "matchmaking", hiddenInfo: !req.showBotCards, lp: req.lp ?? 8000, numberOfGames: 1, ...(req.assistedMode ? { manualSeats: [0] } : {}), undo: true },
      goal: { type: "none" },
      report: { kind: "none", metrics: false, botLog: false, retry: { attempts: 1, baseDelayMs: 1000 }, token: "" },
      issuedAt: Date.now(),
    },
  };
});
require(`${SRC}/index`);
