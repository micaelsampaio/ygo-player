import { useEffect, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import type { PerfReport } from "../../../core/perf-monitor";
import { perfHudEnabled } from "../../../core/render-on-demand";
import { collectPerfReport, copyText } from "./collect";

const REFRESH_MS = 1000;

/** The HUD's lines for a report (pure, for tests). */
export function perfHudLines(r: PerfReport): string[] {
  const ms = (v: number | null) => (v === null ? "–" : v.toFixed(1));
  return [
    `${r.fps.toFixed(0)} fps · frame p50 ${ms(r.frameMs.p50)} / p95 ${ms(r.frameMs.p95)} / p99 ${ms(r.frameMs.p99)} ms (${r.windowS}s)`,
    `long tasks ${r.longTasks.count} (${r.longTasks.totalMs} ms, max ${r.longTasks.maxMs})`,
    `draws ${r.gl.calls} · tris ${r.gl.triangles} · textures ${r.gl.textures} (${r.gl.textureMB ?? "–"} MB)`,
    `heap ${r.heapMB ?? "–"} MB · DPR ${r.device.dpr} · canvas ${r.device.canvas.width}x${r.device.canvas.height}`,
    `visuals ${r.visuals} · render ${r.renderMode}`,
  ];
}

export function PerfHudView({ report, onCopy, copied }: { report: PerfReport; onCopy(): void; copied: boolean | null }) {
  return (
    <div className="ygo-perf-hud" role="status" aria-label="Performance" style={{
      position: "absolute", top: 8, left: 8, zIndex: 150, padding: "6px 8px", borderRadius: 4, pointerEvents: "auto",
      background: "rgba(0, 0, 0, 0.75)", color: "#d1fae5", font: "11px/1.35 ui-monospace, Menlo, monospace", maxWidth: "calc(100vw - 16px)",
    }}>
      {perfHudLines(report).map((line) => <div key={line.slice(0, 12)}>{line}</div>)}
      <button type="button" className="ygo-btn ygo-btn-sm ygo-btn-action" style={{ marginTop: 4 }} onClick={onCopy}>
        {copied === null ? "Copy report" : copied ? "Copied" : "Copy failed"}
      </button>
    </div>
  );
}

/** The hidden perf HUD: only with ?perf=1 (perfHudEnabled). Nothing is sent anywhere; "Copy report" copies the JSON. */
export function PerfHud({ duel }: { duel: YGODuel }) {
  const [enabled] = useState(() => perfHudEnabled());
  const [report, setReport] = useState<PerfReport | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => { try { setReport(collectPerfReport(duel)); } catch { /* a duel being torn down */ } };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [duel, enabled]);
  if (!enabled || !report) return null;
  const onCopy = async () => {
    const ok = await copyText(JSON.stringify(collectPerfReport(duel), null, 2));
    setCopied(ok);
    setTimeout(() => setCopied(null), 2000);
  };
  return <PerfHudView report={report} onCopy={onCopy} copied={copied} />;
}
