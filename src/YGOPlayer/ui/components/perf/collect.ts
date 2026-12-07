import type { YGODuel } from "../../../core/YGODuel";
import { buildPerfReport, gpuRenderer, sceneTextures, type PerfReport } from "../../../core/perf-monitor";
import { renderMode } from "../../../core/render-on-demand";

let gpuName: string | null | undefined;

/** The perf report for `duel` now: frames and long tasks from its sampler, the renderer's counters, the device. */
export function collectPerfReport(duel: YGODuel, now = performance.now()): PerfReport {
  const renderer = duel.core.renderer;
  const info = renderer.info;
  const canvas = renderer.domElement;
  if (gpuName === undefined) gpuName = gpuRenderer(renderer.getContext() as never);
  const textures = sceneTextures([duel.core.scene, duel.core.sceneOverlay] as never);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  return buildPerfReport({
    frames: duel.frameSampler.frames(now),
    longTasks: duel.frameSampler.longTaskSummary(now),
    gl: {
      calls: info.render.calls,
      triangles: info.render.triangles,
      textures: textures.count,
      geometries: info.memory.geometries,
      programs: info.programs?.length,
      textureMB: textures.mb,
    },
    heapMB: memory ? Math.round((memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
    dpr: typeof devicePixelRatio === "number" ? devicePixelRatio : 1,
    canvas: { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
    visuals: duel.settings.getVisuals(),
    renderMode: renderMode(),
    renderStats: { frames: duel.renderStats.frames, skipped: duel.renderStats.skipped, ticks: duel.renderStats.ticks },
    gpu: gpuName,
    userAgent: nav?.userAgent ?? "",
    platform: nav?.platform,
    cores: nav?.hardwareConcurrency,
    deviceMemoryGB: nav?.deviceMemory,
  });
}

/** Copies `text`: the Clipboard API, or a selected textarea where it isn't allowed. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* falls back below */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
