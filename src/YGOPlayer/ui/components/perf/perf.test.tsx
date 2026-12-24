import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { buildPerfReport } from "../../../core/perf-monitor";
import { PerfHud, PerfHudView, perfHudLines } from "./PerfHud";
import { SLOW_DUEL_TEXT, SlowDuelSuggestion, SlowDuelSuggestionView } from "./SlowDuelSuggestion";
import type { YGODuel } from "../../../core/YGODuel";
import { EventBus } from "../../../scripts/event-bus";
import { installMiniDom } from "../player-hud/mini-dom.test-helper";

const report = () => buildPerfReport({
  frames: { fps: 59.8, p50: 16.7, p95: 18.2, p99: 33.4, frames: 598, windowS: 10 },
  longTasks: { count: 2, totalMs: 140, maxMs: 90, perMin: 12 },
  gl: { calls: 104, triangles: 10644, textures: 48, geometries: 260, textureMB: 48.5 },
  heapMB: 52.1, dpr: 2, canvas: { width: 2880, height: 1800, cssWidth: 1440, cssHeight: 900 },
  visuals: "reduced", renderMode: "auto", gpu: null, userAgent: "UA",
});

describe("the perf HUD", () => {
  it("shows fps, frame percentiles, long tasks, draws, textures, heap, DPR, canvas and the Visuals level", () => {
    const text = perfHudLines(report()).join("\n");
    for (const part of ["60 fps", "p50 16.7", "p95 18.2", "p99 33.4", "long tasks 2 (140 ms, max 90)", "draws 104", "tris 10644", "textures 48 (48.5 MB)", "heap 52.1 MB", "DPR 2", "canvas 2880x1800", "visuals reduced"]) {
      expect(text).toContain(part);
    }
  });
  it("has a Copy report button", () => {
    const html = renderToStaticMarkup(<PerfHudView report={report()} onCopy={() => {}} copied={null} />);
    expect(html).toContain("Copy report");
  });
  it("is hidden without ?perf=1", () => {
    const duel = {} as YGODuel;
    expect(renderToStaticMarkup(<PerfHud duel={duel} />)).toBe("");
  });
});

describe("the slow-duel suggestion", () => {
  it("asks, with Switch to Slim and Not now", () => {
    const onSwitch = vi.fn(), onDismiss = vi.fn();
    const html = renderToStaticMarkup(<SlowDuelSuggestionView onSwitch={onSwitch} onDismiss={onDismiss} />);
    expect(html).toContain(SLOW_DUEL_TEXT);
    expect(html).toContain("Switch to Slim");
    expect(html).toContain("Not now");
    expect(onSwitch).not.toHaveBeenCalled();
  });
  it("shows nothing and changes nothing on its own", () => {
    const setVisuals = vi.fn();
    const duel = { settings: { setVisuals, getVisuals: () => "full" }, frameSampler: { frames: () => ({ p95: 99 }) } } as unknown as YGODuel;
    expect(renderToStaticMarkup(<SlowDuelSuggestion duel={duel} />)).toBe("");
    expect(setVisuals).not.toHaveBeenCalled();
  });
  it("steps aside for a question and for what the player opened, and stays away for the second tap of an answer", () => {
    vi.useFakeTimers();
    const dom = installMiniDom();
    const events = new EventBus<Record<string, (payload: { open: boolean }) => void>>();
    const duel = { events, settings: { getVisuals: () => "full" }, frameSampler: { frames: () => ({ p95: 99 }) } } as unknown as YGODuel;
    const root = createRoot(dom.container as never);
    const render = (boardTaken: boolean) => act(() => root.render(<SlowDuelSuggestion duel={duel} boardTaken={boardTaken} />));
    const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    const ask = (open: boolean) => act(() => events.dispatch("relay-decision", { open }));
    const up = () => dom.container.textContent.includes(SLOW_DUEL_TEXT);
    render(false);
    advance(60_000);
    expect(up()).toBe(true);
    ask(true);
    expect(up()).toBe(false);
    ask(false);
    advance(500);
    expect(up()).toBe(false);
    advance(3000);
    expect(up()).toBe(true);
    render(true);
    expect(up()).toBe(false);
    act(() => root.unmount());
    dom.restore();
    vi.useRealTimers();
  });
});
