import { useEffect, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";

/**
 * Item 114: a saved replay whose board drifted from the live duel loads with
 * the moves that could not be shown skipped (ygo-core skippedReplayCommands).
 * Never silent: this says how many, until the viewer closes it.
 */
export function replaySkipMessage(skipped: number): string | null {
  if (skipped <= 0) return null;
  return skipped === 1
    ? "1 move of this replay could not be shown, so the board may differ from the live duel after it."
    : `${skipped} moves of this replay could not be shown, so the board may differ from the live duel after them.`;
}

/** The count, from a core that reports it (older cores don't: 0). */
export function skippedReplayCount(duel: Pick<YGODuel, "ygo"> | undefined): number {
  const skipped = (duel?.ygo as { skippedReplayCommands?: readonly unknown[] } | undefined)?.skippedReplayCommands;
  return Array.isArray(skipped) ? skipped.length : 0;
}

export function ReplaySkipNoticeView({ message, onClose, top = 12, alert = false }: { message: string; onClose(): void; top?: number; alert?: boolean }) {
  return (
    <div className="ygo-replay-skip" role={alert ? "alert" : "status"} style={{
      position: "absolute", top, left: "50%", transform: "translateX(-50%)", zIndex: 50,
      display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 6, fontSize: 13,
      background: "rgba(30, 26, 16, 0.92)", border: "1px solid rgb(234, 179, 8)", color: "#fef3c7", width: "max-content", maxWidth: "min(560px, calc(100vw - 40px))",
    }}>
      <span>{message}</span>
      <button type="button" className="ygo-btn ygo-btn-action" style={{ minWidth: 44, minHeight: 44 }} onClick={onClose}>Close</button>
    </div>
  );
}

export function ReplaySkipNotice({ duel }: { duel: YGODuel }) {
  const count = skippedReplayCount(duel);
  // Closed for this count only: another replay (another count) shows again.
  const [closedFor, setClosedFor] = useState<number | null>(null);
  const message = replaySkipMessage(count);
  if (closedFor === count || !message) return null;
  return <ReplaySkipNoticeView message={message} onClose={() => setClosedFor(count)} />;
}

export const ASSIST_OFF_MESSAGE = "Assisted Mode is off for this game: the rules engine stopped on our side. The duel goes on by hand, so make your moves yourself.";
const ASSIST_OFF_SHOWN_MS = 20000;

/** The server took Assisted Mode off mid-duel: said once on the board (the chat may be closed on a phone), gone by itself or on a tap. */
export function AssistOffNotice({ duel }: { duel: YGODuel }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const on = () => setShown(true);
    duel.events.on("assist-off", on);
    return () => duel.events.off("assist-off", on);
  }, [duel]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), ASSIST_OFF_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  if (!shown) return null;
  // On a phone the opponent's life points sit at the top right: the notice goes under them.
  const phone = typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 767px)").matches;
  return <ReplaySkipNoticeView message={ASSIST_OFF_MESSAGE} top={phone ? 108 : 12} alert onClose={() => setShown(false)} />;
}
