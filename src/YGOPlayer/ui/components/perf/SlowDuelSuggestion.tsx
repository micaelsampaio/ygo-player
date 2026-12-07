import { useEffect, useRef, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import { SLOW_CHECK_MS, SlowDuelAdvisor } from "../../../core/perf-monitor";

export const SLOW_DUEL_TEXT = "This duel is running slowly on this device. Try Visuals: Slim?";

export function SlowDuelSuggestionView({ onSwitch, onDismiss }: { onSwitch(): void; onDismiss(): void }) {
  return (
    <div className="ygo-slow-duel" role="status" style={{
      position: "absolute", bottom: 70, left: "50%", transform: "translateX(-50%)", zIndex: 125, width: "max-content",
      display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 6, fontSize: 13,
      background: "rgba(20, 24, 32, 0.92)", border: "1px solid rgba(148, 163, 184, 0.5)", color: "#e5e7eb", maxWidth: "calc(100vw - 32px)",
    }}>
      <span>{SLOW_DUEL_TEXT}</span>
      <button type="button" className="ygo-btn ygo-btn-sm ygo-btn-primary" onClick={onSwitch}>Switch to Slim</button>
      <button type="button" className="ygo-btn ygo-btn-sm ygo-btn-action" onClick={onDismiss}>Not now</button>
    </div>
  );
}

/**
 * Suggests Visuals: Slim when this duel's frames stay slow (SlowDuelAdvisor): at most once a
 * duel, not after "Not now" in this session, never while Slim. Only the click changes the level.
 */
export function SlowDuelSuggestion({ duel }: { duel: YGODuel }) {
  const advisor = useRef<SlowDuelAdvisor | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    advisor.current = new SlowDuelAdvisor();
    const timer = setInterval(() => {
      const a = advisor.current;
      if (!a) return;
      const now = performance.now();
      const hidden = typeof document !== "undefined" && document.hidden;
      if (a.update(now, duel.frameSampler.frames(now, SLOW_CHECK_MS).p95, duel.settings.getVisuals(), hidden)) setShown(true);
    }, SLOW_CHECK_MS);
    return () => clearInterval(timer);
  }, [duel]);
  if (!shown) return null;
  return <SlowDuelSuggestionView
    onSwitch={() => { duel.settings.setVisuals("slim"); setShown(false); }}
    onDismiss={() => { advisor.current?.snooze(); setShown(false); }}
  />;
}
