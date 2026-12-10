import { useState } from "react";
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

export function ReplaySkipNoticeView({ message, onClose }: { message: string; onClose(): void }) {
  return (
    <div className="ygo-replay-skip" role="status" style={{
      position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 50,
      display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 6, fontSize: 13,
      background: "rgba(30, 26, 16, 0.92)", border: "1px solid rgb(234, 179, 8)", color: "#fef3c7", maxWidth: "calc(100vw - 32px)",
    }}>
      <span>{message}</span>
      <button type="button" className="ygo-btn ygo-btn-action" onClick={onClose}>Close</button>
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
