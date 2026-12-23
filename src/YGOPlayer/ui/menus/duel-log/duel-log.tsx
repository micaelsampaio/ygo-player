import "./duel-log.css";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentType } from "react";
import { YGODuel } from "../../../core/YGODuel";
import { YGODuelEvents } from "ygo-core";
import { DefaultLogRow } from "./default-log";
import { StartHandLogRow } from "./start-hand";
import { LifePointsLogRow } from "./lp-log";
import { NoteLogRow } from "./note-log";
import { stopPropagationCallback } from "../../../scripts/utils";
import { DuelPhaseLogRow } from "./duel-log-phase";
import { DuelTurnLogRow } from "./duel-log-turn";
import { CoinFlipLogRow } from "./coin-flip-log";
import { TurnOrderLogRow } from "./turn-order-log";
import { DiceRollLogRow } from "./dice-roll-log";
import { AdmitDefeatLogRow } from "./admit-defeat-log";
import { ShowHandLogRow } from "./show-hand-log";
import { ChainResolvedLogRow } from "./chain-resolved-log";
import { ChainLinkResolvedLogRow } from "./chain-link-resolved-log";
import type { LogRowProps } from "./log-row-props";
import { subscribeDuelLogs } from "./duel-log-subscription";
import type { UiMenuState } from "../../ui-types";
import { isLoneScale, PLACED_SCALE } from "../../../domain/pendulum";
import { logPlace, type LogPlace } from "./log-place";

/** Each log type's row; a row's props narrow `log` to its own log type. */
const COMPONENTS: Partial<Record<string, ComponentType<LogRowProps<never>>>> = {
  [YGODuelEvents.LogType.DuelTurn]: DuelTurnLogRow,
  [YGODuelEvents.LogType.DuelPhase]: DuelPhaseLogRow,
  [YGODuelEvents.LogType.StartHand]: StartHandLogRow,
  [YGODuelEvents.LogType.SwapHand]: StartHandLogRow,
  [YGODuelEvents.LogType.ShowHand]: ShowHandLogRow,
  [YGODuelEvents.LogType.LifePoints]: LifePointsLogRow,
  [YGODuelEvents.LogType.Note]: NoteLogRow,
  [YGODuelEvents.LogType.CoinFlip]: CoinFlipLogRow,
  [YGODuelEvents.LogType.TurnOrder]: TurnOrderLogRow,
  [YGODuelEvents.LogType.DiceRoll]: DiceRollLogRow,
  [YGODuelEvents.LogType.AdmitDefeat]: AdmitDefeatLogRow,
  [YGODuelEvents.LogType.ChainResolved]: ChainResolvedLogRow,
  [YGODuelEvents.LogType.ChainLinkResolved]: ChainLinkResolvedLogRow,
};

/** The row component for `log` (DefaultLogRow for card moves and anything unlisted). */
function rowFor(log: YGODuelEvents.DuelLog): ComponentType<LogRowProps> {
  // COMPONENTS is keyed by log type, so the row's log type matches `log`.
  return (COMPONENTS[log.type] ?? DefaultLogRow) as ComponentType<LogRowProps>;
}

/**
 * The cards an activation targets: the Target logs right next to its Activate row (before it,
 * as the engine reports the targets with the activation, or after it), by the same player.
 * Those rows aren't listed on their own: the activation's row names them.
 */
export function targetsOf(logs: YGODuelEvents.DuelLog[], index: number): Array<{ id: number; zone?: string; position?: string }> {
  const act = logs[index] as { type: string; player: number };
  if (act.type !== YGODuelEvents.LogType.Activate) return [];
  const out: Array<{ id: number; zone?: string; position?: string }> = [];
  const take = (i: number) => {
    const t = logs[i] as { type?: string; player?: number; id?: unknown; originZone?: string; position?: string } | undefined;
    if (!t || t.type !== YGODuelEvents.LogType.Target || t.player !== act.player || typeof t.id !== "number") return false;
    out.push({ id: t.id, zone: t.originZone, ...(t.position ? { position: t.position } : {}) });
    return true;
  };
  // After it, unless a following Activate claims them as its own (its Target logs come first).
  for (let i = index + 1; take(i); i++) { /* collects */ }
  if (!out.length) {
    const before: Array<{ id: number; zone?: string; position?: string }> = [];
    for (let i = index - 1; i >= 0; i--) {
      const t = logs[i] as { type?: string; player?: number; id?: unknown; originZone?: string; position?: string };
      if (t.type !== YGODuelEvents.LogType.Target || t.player !== act.player || typeof t.id !== "number") break;
      before.unshift({ id: t.id, zone: t.originZone, ...(t.position ? { position: t.position } : {}) });
    }
    // Before it only when no earlier activation sits right before those Target logs (they'd be its).
    const first = index - before.length - 1;
    const owner = first >= 0 ? (logs[first] as { type: string }).type : null;
    if (owner !== YGODuelEvents.LogType.Activate) out.push(...before);
  }
  return out;
}

/**
 * A search's reveal (ToHandCommand's reveal: the card shown from the hand) is part of its "To
 * Hand" row: the board shows it, the log doesn't list it again.
 */
export function isRevealOfItsToHand(logs: YGODuelEvents.DuelLog[], index: number): boolean {
  const log = logs[index] as { type: string; id?: number };
  const prev = logs[index - 1] as { type: string; id?: number } | undefined;
  return log.type === YGODuelEvents.LogType.Reveal && prev?.type === "To Hand" && prev.id === log.id;
}

/**
 * The steps of an activation that the core logs on their own lines are part of its "Activate" row
 * (which keeps where the card came from and its previous position): a Spell's move from the hand to
 * its zone right before it activates there, and a Set card's flip face-up right after it activates.
 * A move or flip of the card for any other reason is listed as before.
 */
export function isPartOfItsActivation(logs: YGODuelEvents.DuelLog[], index: number): boolean {
  type Row = { type: string; id?: number; zone?: string; originZone?: string };
  const log = logs[index] as Row;
  if (log.type === YGODuelEvents.LogType.MoveCard) {
    const next = logs[index + 1] as Row | undefined;
    return next?.type === YGODuelEvents.LogType.Activate && next.id === log.id && next.zone === log.zone;
  }
  if (log.type === YGODuelEvents.LogType.ChangeCardPosition) {
    const prev = logs[index - 1] as Row | undefined;
    return prev?.type === YGODuelEvents.LogType.Activate && prev.id === log.id && prev.zone === log.originZone;
  }
  return false;
}

/**
 * A card an effect Sets (Dracotail Urgula: "Set 1 Dracotail Spell/Trap" from the GY) is logged as a
 * move to its Spell & Trap Zone face-up and then a flip face-down: one "Set" row (where it came from
 * and the zone it went to), the board still plays both steps. True for the move of such a pair.
 */
export function isSetByMove(logs: YGODuelEvents.DuelLog[], index: number): boolean {
  type Row = { type: string; id?: number; zone?: string; originZone?: string; position?: string };
  const log = logs[index] as Row;
  const next = logs[index + 1] as Row | undefined;
  return log.type === YGODuelEvents.LogType.MoveCard && !!log.zone && log.position !== "facedown"
    && next?.type === YGODuelEvents.LogType.ChangeCardPosition && next.id === log.id && next.originZone === log.zone && next.position === "facedown";
}

/** Follows the plates and the options panel while the log is open (a plate grows with its turn chip, the panel folds or is dragged). */
function useLogPlace(ref: { current: HTMLDivElement | null }, isVisible: boolean): LogPlace | null {
  const [place, setPlace] = useState<LogPlace | null>(null);
  useLayoutEffect(() => {
    if (!isVisible) return;
    const measure = () => {
      const el = ref.current;
      const root = el?.closest(".ygo-player-core");
      if (!el || !root) return;
      const boxes = (selector: string) => Array.from(root.querySelectorAll(selector), (e) => e.getBoundingClientRect());
      const next = logPlace(root.getBoundingClientRect(), el.offsetWidth, {
        above: boxes(".ygo-player-hud.ygo-player-1"),
        below: boxes(".ygo-player-hud.ygo-player-0"),
        panels: boxes(".ygo-assisted-options-panel, .ygo-coach-panel"),
      });
      setPlace((prev) => (prev && prev.top === next.top && prev.bottom === next.bottom && prev.right === next.right ? prev : next));
    };
    measure();
    const timer = setInterval(measure, 250);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", measure);
    };
  }, [ref, isVisible]);
  return isVisible ? place : null;
}

/**
 * The end of a chain that was only a scale placed in its zone: nothing resolved, so nothing is
 * listed. With something chained to it the chain is listed as any other.
 */
export function isLoneScaleResolved(logs: YGODuelEvents.DuelLog[], index: number, cardOf: (id: number) => { frameType?: string; type?: string } | null | undefined): boolean {
  const { LogType } = YGODuelEvents;
  if (logs[index].type !== LogType.ChainResolved && logs[index].type !== LogType.ChainLinkResolved) return false;
  for (let i = index - 1; i >= 0; i--) {
    if (logs[i].type === LogType.Activate) return isLoneScale(logs, i, cardOf);
    // Only what the placing itself does comes in between.
    if (logs[i].type === LogType.DuelTurn || logs[i].type === LogType.DuelPhase) return false;
  }
  return false;
}

type Target = { id: number; zone?: string; position?: string };
const withTargetsCache = new WeakMap<YGODuelEvents.DuelLog, { key: string; value: YGODuelEvents.DuelLog }>();
const scaleLogCache = new WeakMap<YGODuelEvents.DuelLog, YGODuelEvents.DuelLog>();
const setLogCache = new WeakMap<YGODuelEvents.DuelLog, YGODuelEvents.DuelLog>();

/**
 * The log with its activation's targets, the same object while they stay the same, so the
 * memoised row doesn't re-render on every log update (a fresh `{ ...log, targets }` did).
 */
export function withTargets(log: YGODuelEvents.DuelLog, targets: Target[]): YGODuelEvents.DuelLog {
  if (!targets.length) return log;
  const key = targets.map((t) => `${t.id}:${t.zone ?? ""}:${t.position ?? ""}`).join("|");
  const cached = withTargetsCache.get(log);
  if (cached?.key === key) return cached.value;
  const value = { ...log, targets } as YGODuelEvents.DuelLog;
  withTargetsCache.set(log, { key, value });
  return value;
}

/** A "Set" row's log (an effect's move + flip folded into one), the same object for the same log. */
export function asSetLog(log: YGODuelEvents.DuelLog): YGODuelEvents.DuelLog {
  let value = setLogCache.get(log);
  if (!value) {
    value = { ...log, type: "Set" } as unknown as YGODuelEvents.DuelLog;
    setLogCache.set(log, value);
  }
  return value;
}

/** A lone scale's row: placed, with no chain link and no effect. The same object for the same log. */
export function asScaleLog(log: YGODuelEvents.DuelLog): YGODuelEvents.DuelLog {
  let value = scaleLogCache.get(log);
  if (!value) {
    value = { ...log, type: PLACED_SCALE, chainLink: undefined, effect: undefined } as unknown as YGODuelEvents.DuelLog;
    scaleLogCache.set(log, value);
  }
  return value;
}

export function DuelLogMenu({ duel, menus }: { duel: YGODuel; menus: UiMenuState[] }) {
  // The core sends the same array each time, so it is kept by reference and a
  // version bump re-renders, instead of copying every log on every update.
  // The rows are memoised on their log, so only new rows render.
  const logsRef = useRef<YGODuelEvents.DuelLog[]>(duel?.ygo?.duelLog?.logs ?? []);
  const [logsVersion, logsChanged] = useReducer((version: number) => version + 1, 0);
  const logs = logsRef.current;
  const cardOf = (id: number) => duel.ygo?.state?.getCardData(id);
  const [isVisible, setVisible] = useState(() => menus.some((menu) => menu.type === "duel-log"));
  const duelLogsContainer = useRef<HTMLDivElement>(null);
  const scrollBottomRef = useRef<boolean>(true);
  const scrollTimerRef = useRef<number>(-1);
  const place = useLogPlace(duelLogsContainer, isVisible);


  const scrollToBottom = () => {
    if (duelLogsContainer.current) {
      scrollBottomRef.current = true;
      duelLogsContainer.current.scrollTop = duelLogsContainer.current.scrollHeight;
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = window.setTimeout(() => {
        scrollBottomRef.current = true;
        duelLogsContainer.current!.scrollTop = duelLogsContainer.current!.scrollHeight;
      }, 10);
    }
  }

  useEffect(() => {
    if (!duel) return;

    return subscribeDuelLogs(duel, (updated) => {
      logsRef.current = updated;
      logsChanged();
    });
  }, [duel]);

  useEffect(() => {
    setVisible(menus.some((menu) => menu.type === "duel-log"));
  }, [menus]);

  useEffect(() => {
    if (isVisible) {
      if (scrollBottomRef.current) {
        scrollToBottom();
      }
    }
    // The column's height changed: the newest row stays in view.
  }, [isVisible, logsVersion, place]);

  useEffect(() => {
    if (isVisible) {
      scrollToBottom();

      const container = duelLogsContainer.current;

      if (!container) return;

      const onScroll = () => {
        const scrollHeight = container.scrollHeight;
        const scrollTop = container.scrollTop;
        const clientHeight = container.clientHeight;
        const isNearBottom = scrollHeight - scrollTop - clientHeight < 150;
        scrollBottomRef.current = isNearBottom;
      }

      container.addEventListener("scroll", onScroll);

      return () => {
        container.removeEventListener("scroll", onScroll);
      }
    } else {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = -1;
    }

  }, [isVisible])

  return (
    <div className={`ygo-duel-log-container ${isVisible ? "" : "ygo-hidden"}`} ref={duelLogsContainer}
      style={place ? { top: place.top, bottom: place.bottom, right: place.right } : undefined}
      role="presentation"
      onClick={stopPropagationCallback}
      onMouseMove={stopPropagationCallback}
      onMouseDown={stopPropagationCallback}
      onMouseUp={stopPropagationCallback}
    >
      {/* Its own close, shown on phones (duel-log.css): there the log covers its floating button. */}
      <div className="ygo-duel-log-header">
        <span>Duel log</span>
        <button
          type="button"
          className="ygo-duel-log-close"
          aria-label="Close duel log"
          title="Close (D)"
          onClick={() => duel.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "duel-log" })}
        >
          ✕
        </button>
      </div>
      <div className="ygo-logs">
        {/* Closed, the log renders no rows: they are built when it opens (logRows keeps each row's props stable). */}
        {isVisible && logs.map((log, index) => {
          if (log.type === YGODuelEvents.LogType.Target) return null;
          if (isRevealOfItsToHand(logs, index) || isPartOfItsActivation(logs, index)) return null;
          if (isLoneScaleResolved(logs, index, cardOf)) return null;
          // The flip of a "Set" pair is its move's row.
          if (index > 0 && isSetByMove(logs, index - 1)) return null;
          const Component = rowFor(log);
          if (isSetByMove(logs, index)) {
            return <DefaultLogRow key={index + "Set"} duel={duel} ygo={duel.ygo} log={asSetLog(log) as never} />;
          }

          const targets = targetsOf(logs, index);
          return (
            <Component
              key={index + log.type}
              duel={duel}
              ygo={duel.ygo}
              index={index}
              log={isLoneScale(logs, index, cardOf) ? asScaleLog(log) : withTargets(log, targets)}
            />
          );
        })}


      </div>
    </div>
  );
}
