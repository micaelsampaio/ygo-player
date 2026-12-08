import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import {
  activationBanner,
  activationBannerMs,
  activationTitle,
  bannerTopUnderHud,
  pushActivationBanner,
  type ActivationBannerItem,
} from "./activation-banner";
import "./style.css";

interface Shown extends ActivationBannerItem {
  ms: number;
  /** The pointer is on its text, or it was clicked open: it stays up, its text in full. */
  held?: boolean;
  expanded?: boolean;
  /** Fading out after it was held past its time. */
  leaving?: boolean;
}

/** The fade-out of a banner let go after its time (style.css: ygo-activation-banner-out). */
const RELEASE_MS = 450;

/**
 * Master Duel-style banner for the opponent's activations, top right under their HUD:
 * "▲ Opponent activated a Trap", the card's name and chain link, and the text of the effect
 * it activated (up to five lines; hover or click the text for all of it, which keeps the banner
 * up until the pointer leaves or it is clicked closed). Purely visual: it never holds the duel's
 * animations, and clicks pass through everywhere but the text. Up to three stack, newest on top.
 */
export function ActivationBanner({ duel }: { duel: YGODuel }) {
  const [shown, setShown] = useState<Shown[]>([]);
  const nextId = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  // Which banners are held (hovered / clicked open) and which are past their time: read by the timers.
  const holds = useRef(new Map<number, { held: boolean; expanded: boolean; due: boolean }>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  };
  const remove = (id: number) => {
    holds.current.delete(id);
    setShown((list) => list.filter((s) => s.id !== id));
  };
  /** Its time is up (or it was let go): gone at once, or after a fade when it was held past its time. */
  const settle = (id: number) => {
    const h = holds.current.get(id);
    if (!h) return remove(id);
    if (h.held || h.expanded) return;
    if (!h.due) return;
    setShown((list) => list.map((s) => (s.id === id ? { ...s, leaving: true } : s)));
    later(() => {
      const now = holds.current.get(id);
      if (!now || (!now.held && !now.expanded)) remove(id);
    }, RELEASE_MS);
  };
  const setHold = (id: number, change: Partial<{ held: boolean; expanded: boolean }>) => {
    const h = holds.current.get(id);
    if (!h) return;
    Object.assign(h, change);
    setShown((list) => list.map((s) => (s.id === id ? { ...s, held: h.held, expanded: h.expanded, leaving: s.leaving && !h.held && !h.expanded } : s)));
    settle(id);
  };

  // Just under the opponent's HUD, measured whenever a banner shows (its size depends on the layout).
  useLayoutEffect(() => {
    if (shown.length === 0) return;
    const el = ref.current;
    const hud = el?.closest(".ygo-player-core")?.querySelector(".ygo-player-hud.ygo-player-1");
    setTop(bannerTopUnderHud(hud?.getBoundingClientRect(), (el?.offsetParent ?? el?.parentElement)?.getBoundingClientRect()));
  }, [shown.length]);

  useEffect(() => {
    const abort = new AbortController();
    const timerSet = timers.current;
    const holdMap = holds.current;

    duel.events.on("card-activated", (event) => {
      const content = activationBanner(event, {
        isOpponent: duel.perspective.getPlayerCssIndex(event.player) === 1,
        enabled: duel.settings.getConfigFromPath("showOpponentActivations") !== false,
        recovering: !!duel.commands?.isRecovering(),
      });
      if (!content) return;
      const id = nextId.current++;
      const ms = activationBannerMs(duel.core.timeScale);
      holds.current.set(id, { held: false, expanded: false, due: false });
      setShown((list) => {
        const next = pushActivationBanner(list, { ...content, id, ms });
        // One pushed out of the stack has no banner left to hold.
        for (const s of list) if (!next.includes(s)) holds.current.delete(s.id);
        return next;
      });
      later(() => {
        const h = holds.current.get(id);
        if (h) h.due = true;
        settle(id);
      }, ms);
    }, { signal: abort.signal });

    return () => {
      abort.abort();
      timerSet.forEach(clearTimeout);
      timerSet.clear();
      holdMap.clear();
      // A new duel in the same root: banners still up would never get their removal timer.
      setShown([]);
    };
    // later / settle only use refs and state setters: a render's copy is as good as any.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel]);

  return (
    <div ref={ref} className="ygo-activation-banners" role="status" aria-live="polite" style={top !== null ? { top } : undefined}>
      {shown.map((s) => {
        const title = activationTitle(s);
        return (
          <div
            key={s.id}
            className={`ygo-activation-banner ygo-activation-${s.kind}${s.held || s.expanded ? " ygo-activation-banner-held" : ""}${s.leaving ? " ygo-activation-banner-leaving" : ""}`}
            style={{ animationDuration: s.leaving ? `${RELEASE_MS}ms` : `${s.ms}ms` }}
            title={title}
          >
            <div className="ygo-activation-banner-label"><span aria-hidden="true">▲ </span>{s.label}</div>
            <div className="ygo-activation-banner-name">
              <span className="ygo-activation-banner-card">{s.name}</span>
              {s.chainLink ? <span className="ygo-activation-banner-cl"> · CL {s.chainLink}</span> : null}
            </div>
            {s.text && (
              <div
                className={`ygo-activation-banner-text${s.held || s.expanded ? " ygo-activation-banner-text-full" : ""}`}
                onPointerEnter={() => setHold(s.id, { held: true })}
                onPointerLeave={() => setHold(s.id, { held: false })}
                onClick={(e) => {
                  e.stopPropagation();
                  setHold(s.id, { expanded: !s.expanded });
                }}
              >
                {s.text}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
