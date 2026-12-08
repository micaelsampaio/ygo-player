import { useEffect, useMemo, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import type { UiMenuState } from "../../ui-types";
import { isSeatedPlayer } from "../../use-duel-turn-state";
import {
    openZoneView,
    readZoneViewing,
    reportsZoneViewing,
    ZONE_VIEWING_EVENT,
    ZONE_VIEWING_STALE_MS,
    ZoneViewingSender,
    type ZoneView,
} from "./zone-viewing";

/** Tells the other duelist which pile viewer is open here (zone-viewing.ts). Renders nothing. */
export function ZoneViewingReporter({ duel, menus }: { duel: YGODuel; menus: UiMenuState[] }) {
    const enabled = reportsZoneViewing({
        isPlayerClient: isSeatedPlayer(duel),
        roomId: duel.serverActions?.room?.id?.() ?? null,
        options: duel.ygo?.options,
    });
    const sender = useMemo(() => enabled
        ? new ZoneViewingSender((payload) => { duel.serverActions?.room?.send?.(ZONE_VIEWING_EVENT, { ...payload }); })
        : null, [duel, enabled]);
    useEffect(() => () => sender?.dispose(), [sender]);

    const playerIndex = duel.perspective?.playerIndex ?? 0;
    const view = sender ? openZoneView(menus, playerIndex) : null;
    const key = view ? `${view.zone}:${view.owner}` : "";
    useEffect(() => { sender?.update(view); }, [sender, key]);
    return null;
}

type ViewingEvents = {
    on: (event: "opponent-zone-viewing", listener: (data: unknown) => void) => void;
    off: (event: "opponent-zone-viewing", listener: (data: unknown) => void) => void;
};

/**
 * Follows the opponent's duel:viewing events and calls `onChange` with what they are viewing
 * (null once closed, or when nothing was heard for ZONE_VIEWING_STALE_MS). Returns the stop function.
 */
export function watchOpponentZoneView(events: ViewingEvents, onChange: (view: ZoneView | null) => void): () => void {
    let staleTimer: ReturnType<typeof setTimeout> | null = null;
    const clearStale = () => {
        if (staleTimer) clearTimeout(staleTimer);
        staleTimer = null;
    };
    const onViewing = (data: unknown) => {
        const event = readZoneViewing(data);
        if (!event) return;
        clearStale();
        if (!event.open) { onChange(null); return; }
        onChange({ zone: event.zone, owner: event.owner });
        staleTimer = setTimeout(() => { staleTimer = null; onChange(null); }, ZONE_VIEWING_STALE_MS);
    };
    events.on("opponent-zone-viewing", onViewing);
    return () => {
        events.off("opponent-zone-viewing", onViewing);
        clearStale();
    };
}

/** What the opponent is viewing (watchOpponentZoneView); null when nothing, or while `active` is off. */
export function useOpponentZoneView(duel: YGODuel, active: boolean): ZoneView | null {
    const [view, setView] = useState<ZoneView | null>(null);
    useEffect(() => watchOpponentZoneView(duel.events, setView), [duel]);
    return active ? view : null;
}
