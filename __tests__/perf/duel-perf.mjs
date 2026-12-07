// Duel perf regression guard (item 33). Local only, not in CI.
//
// Plays a scripted live bot duel against a LOCAL socket server and fails when a budget is
// exceeded. Needs, all on 127.0.0.1:
//   - the socket server from local-socket.cts on :3013 (HUMAN_FIRST=1 so the scripted human attacks);
//   - a card CDN on :8093 (ygo-data/data, with CORS);
//   - this harness served by Vite on :5193 (root: ygo-player/__tests__).
// Run with Playwright's library (from ygo101-web), one process:
//   PLAYWRIGHT_FROM=<ygo101-web>/package.json DECKS=<decks.json> rtk proxy node __tests__/perf/duel-perf.mjs
// DECKS is { deck: {mainDeck, extraDeck}, botDeck: {...} }. CHROME_PATH picks the browser binary when
// that Playwright wants a build that isn't installed. CPU=4 throttles the CPU (budgets are for 1x).
import { createRequire } from "module";
import fs from "fs";

export const BUDGETS = {
  /**
   * Draw calls in a drawn frame, p95 over the run. 200 = measured (p95 169 on 2026-12-07, peaks
   * 205-222 in earlier runs) plus a margin; the first 150 was an unmeasured target.
   */
  drawCallsP95: 200,
  /** Aspirational, not checked: the next draw-call optimisation aims for p95 <= this. */
  drawCallsP95Target: 150,
  /** Frame time p95 at 1x CPU (ms), from the player's own sampler. */
  frameP95Ms: 20,
  /** Long tasks longer than this (ms) ... */
  longTaskMs: 200,
  /** ... allowed in the run. */
  longTasksOver: 0,
};

const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.cwd()}/package.json`);
const { chromium } = require("playwright");
const PAGE = process.env.PERF_PAGE || "http://127.0.0.1:5193/perf/bot-duel.html";
const SECS = Number(process.env.SECS || 90);
const CPU = Number(process.env.CPU || 1);
const decks = JSON.parse(fs.readFileSync(process.env.DECKS, "utf8"));
const exe = process.env.CHROME_PATH || undefined;

const browser = await chromium.launch({ executablePath: exe, args: ["--use-angle=metal", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
let failed = false;
try {
  await page.goto(PAGE);
  await page.evaluate((d) => window.__start({ ...d, assistedMode: true, lp: 24000 }), decks);
  const ready = async () => page.evaluate(() => !!window.YGO_WEB_COMPONENT?.duel?.ygo && (document.querySelectorAll(".ygo-assisted-options-panel button.ygo-card-item").length > 0 || !!document.querySelector('[aria-label="Expand options"]')));
  for (let end = Date.now() + 120000; Date.now() < end && !(await ready());) await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  await page.evaluate(() => {
    const duel = window.YGO_WEB_COMPONENT.duel; const r = duel.core.renderer;
    window.__calls = []; window.__longTasks = [];
    const draw = duel.core.draw.bind(duel.core);
    duel.core.draw = () => { draw(); window.__calls.push(r.info.render.calls); };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longTasks.push(e.duration); }).observe({ type: "longtask" }); } catch { /* not Chromium */ }
  });
  // The scripted sequence: the duel moves through the assist API (what a player's clicks send),
  // with real hover sweeps and the duel log opened and closed.
  const end = Date.now() + SECS * 1000;
  for (let i = 0; Date.now() < end; i++) {
    await page.evaluate(async () => {
      const s = window.__socket, roomId = window.__roomId;
      const q = await s.emitWithAck("duel:assist:query", { roomId });
      if (!q?.available) return;
      const ch = (commandType, data) => s.emitWithAck("duel:assist:choose", { roomId, commandType, data });
      if (q.pending === "chain") return ch("Pass", {});
      if (q.pending === "prompt") {
        const p = q.prompt;
        const data = p.kind === "place" ? (() => { const loc = (p.flag & 0x1f) === 0x1f ? 8 : 4; const sh = loc === 8 ? 8 : 0; return { player: p.player, loc, seq: [0, 1, 2, 3, 4].find((x) => !((p.flag >>> 0) & ((1 << x) << sh))) }; })()
          : p.kind === "position" ? { position: (p.positions & 1) ? 1 : p.positions & -p.positions }
          : p.kind === "yesNo" || p.kind === "effectYesNo" ? { yes: 1 } : p.kind === "option" ? { option: 0 } : p.kind === "unselectCard" ? { index: 0 } : { indices: [0] };
        return ch("Respond Prompt", data);
      }
      const o = q.options || {};
      if (q.pending === "battle" && o.attackable?.length) return ch("Attack", { attackingId: o.attackable[0].code });
      if (o.summonable?.length) return ch("Normal Summon", { id: o.summonable[0].code });
      if (q.nextPhase) return ch("Duel Phase", { phase: q.nextPhase });
    }).catch(() => {});
    for (let k = 0; k < 10; k++) { await page.mouse.move(520 + ((i * 7 + k) % 12) * 35, k % 2 ? 840 : 450); await page.waitForTimeout(40); }
    if (i % 15 === 14) { await page.keyboard.press("d"); await page.waitForTimeout(600); await page.keyboard.press("d"); }
    await page.waitForTimeout(300);
  }
  const r = await page.evaluate(() => {
    const duel = window.YGO_WEB_COMPONENT.duel; const now = performance.now();
    const calls = [...window.__calls].sort((a, b) => a - b);
    return { frames: duel.frameSampler.frames(now), callsP95: calls[Math.max(0, Math.ceil(calls.length * 0.95) - 1)] ?? 0, callsMax: calls[calls.length - 1] ?? 0, drawn: calls.length, longTasks: window.__longTasks };
  });
  const over = r.longTasks.filter((d) => d > BUDGETS.longTaskMs);
  const result = { cpu: CPU, secs: SECS, frameMs: { p50: r.frames.p50, p95: r.frames.p95, p99: r.frames.p99 }, drawCalls: { p95: r.callsP95, max: r.callsMax, frames: r.drawn }, longTasks: { count: r.longTasks.length, over200: over.length, max: Math.round(Math.max(0, ...r.longTasks)) }, errors };
  console.log(JSON.stringify(result, null, 1));
  const checks = [
    ["draw calls p95", r.callsP95 <= BUDGETS.drawCallsP95, `${r.callsP95} <= ${BUDGETS.drawCallsP95}`],
    ...(CPU === 1 ? [["frame time p95 at 1x", (r.frames.p95 ?? 0) <= BUDGETS.frameP95Ms, `${r.frames.p95} ms <= ${BUDGETS.frameP95Ms} ms`]] : []),
    [`long tasks over ${BUDGETS.longTaskMs} ms`, over.length <= BUDGETS.longTasksOver, `${over.length} <= ${BUDGETS.longTasksOver}`],
  ];
  for (const [name, ok, detail] of checks) {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
    if (!ok) failed = true;
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
