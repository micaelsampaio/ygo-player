import type { ReactNode } from "react";
import { useDuelPerspective } from "../../duel-perspective";

/**
 * A row's frame. Not memoised: its `children` are new elements on every render of the row, so a
 * memo here never matched; the row components themselves are the memoised layer.
 */
export function DuelLogRow({ log, className, children }: { log: { player: number }, className?: string, children: ReactNode }) {

    const perspective = useDuelPerspective();
    const player = `ygo-player-${perspective.getPlayerCssIndex(log.player)}`;

    return <div className={`ygo-duel-log-row ${player}${className ? ` ${className}` : ""}`}>
        {children}
    </div>
}

export function DuelLogContainer({ children }: { children: ReactNode }) {
    return <div className="ygo-duel-log-content">
        {children}
    </div>
};