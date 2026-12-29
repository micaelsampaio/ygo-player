import { useEffect, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import type { BoardDesyncNotice } from "../../../domain/board-desync";

/** The board lost track of the duel (domain/board-desync.ts): the notice and its "Reload the duel" button. */
export function BoardDesyncBannerView({ notice, onReload }: { notice: BoardDesyncNotice; onReload(): void }) {
  return (
    <div className="ygo-board-desync" role="alert" style={{
      position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 50,
      display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 6, fontSize: 13,
      background: "rgba(30, 20, 20, 0.92)", border: "1px solid rgb(239, 68, 68)", color: "#fecaca", maxWidth: "calc(100vw - 32px)",
    }}>
      <span>{notice.message}</span>
      <button type="button" className="ygo-btn ygo-btn-action" onClick={onReload}>{notice.reloadLabel}</button>
    </div>
  );
}

export function BoardDesyncBanner({ duel }: { duel: YGODuel }) {
  const [notice, setNotice] = useState<BoardDesyncNotice | null>(null);
  useEffect(() => {
    const onDesync = (payload: { notice: BoardDesyncNotice | null }) => setNotice(payload.notice);
    duel.events.on("board-desync", onDesync);
    return () => duel.events.off("board-desync", onDesync);
  }, [duel]);
  if (!notice) return null;
  return <BoardDesyncBannerView notice={notice} onReload={() => notice.reload()} />;
}
