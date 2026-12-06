import { SLIM_CLASS } from "../core/slim-mode";

/** The player's root classes. */
export function rootClassName({ isMobile, reduce, slim }: { isMobile: boolean; reduce: boolean; slim: boolean }): string {
    return `ygo-player-core ${isMobile ? "ygo-is-mobile" : ""}${reduce ? " ygo-reduce-motion" : ""}${slim ? ` ${SLIM_CLASS}` : ""}`;
}
