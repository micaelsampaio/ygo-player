import { useCallback, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import { ConfirmDialog } from "../../components/ConfirmDialog";

/** Why a player surrenders a bot duel (the server's LEAVE_REASONS): one optional tap. */
const LEAVE_REASONS: Array<{ id: string; label: string }> = [
    { id: "too-hard", label: "Too hard" },
    { id: "too-easy", label: "Too easy" },
    { id: "stuck", label: "Nothing happens" },
    { id: "broken", label: "Something's broken" },
    { id: "too-slow", label: "Too slow" },
    { id: "practising", label: "Just practising" },
];

/** "Surrender?", from Settings and from the phone's menu. `close` runs on both answers, before the surrender. */
export function SurrenderDialog({ duel, visible, close }: { duel: YGODuel; visible: boolean; close: (surrendered: boolean) => void }) {
    const [leaveReason, setLeaveReason] = useState<string | null>(null);
    // Bot duels: the reason helps tell a bot that's too strong from a duel that got stuck.
    const askReason = !!duel.ygo?.options?.botDuel && !!duel.assist?.leaveFeedback;
    const cancel = useCallback(() => { setLeaveReason(null); close(false); }, [close]);

    const surrender = () => {
        close(true);
        // Sent first, on the same socket, so it reaches the game's log before the surrender.
        if (askReason && leaveReason) void duel.assist!.leaveFeedback!(leaveReason).catch(() => undefined);
        setLeaveReason(null);
        duel.gameActions.admitDefeat({ player: duel.serverActions.getActivePlayer() });
    };

    return <ConfirmDialog
        visible={visible}
        title="Surrender?"
        confirmLabel="Surrender"
        onCancel={cancel}
        onConfirm={surrender}
    >
        You will lose this duel. This can't be undone.
        {askReason && (
            <div className="ygo-leave-reasons" role="group" aria-label="Why are you leaving? (optional)">
                <p className="ygo-leave-reasons-title">Why are you leaving? <span>(optional)</span></p>
                <div className="ygo-leave-reasons-list">
                    {LEAVE_REASONS.map((r) => (
                        <button
                            key={r.id}
                            type="button"
                            aria-pressed={leaveReason === r.id}
                            className={leaveReason === r.id ? "ygo-leave-reason ygo-leave-reason-active" : "ygo-leave-reason"}
                            onClick={() => setLeaveReason(leaveReason === r.id ? null : r.id)}
                        >
                            {r.label}
                        </button>
                    ))}
                </div>
            </div>
        )}
    </ConfirmDialog>;
}
