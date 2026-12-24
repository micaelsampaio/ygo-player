import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Card } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import { canOpenCardDetail } from "../../domain/readable-card";
import { clickableProps } from "../components/a11y";
import { bindEscapeToCancel } from "../components/escape-to-cancel";
import { useDialogFocus } from "../components/use-dialog-focus";
import { LOCAL_DECISION_EVENT } from "../local-deciding";
import { CHAIN_STOP_BADGE, nextChainStops } from "./chain-stops-button";
import { CHAIN_STOP_CHOICES } from "./chain-stops-control";
import type { UndoState } from "./undo-buttons";

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

function Row({ label, value, hint, danger, ...button }: {
  label: string; value?: string; hint?: string; danger?: boolean; disabled?: boolean; onClick: () => void; "aria-pressed"?: boolean;
}) {
  return <button type="button" className={`ygo-menu-row${danger ? " ygo-menu-row-danger" : ""}`} {...button}>
    <span className="ygo-menu-row-label">{label}</span>
    {value && <span className="ygo-menu-row-value">{value}</span>}
    {hint && <span className="ygo-menu-row-hint">{hint}</span>}
  </button>;
}

/**
 * The phone's duel menu: one sheet along the bottom with a row in words for everything a desktop has
 * as round buttons, plus reading the last card and giving up. It closes for whatever a row opens and
 * for a question of the duel; Chain stops and Card counts change in place.
 */
export function MobileMenuSheet({ duel, close, card, undo, stats, onSurrender }: {
  duel: YGODuel;
  close: () => void;
  /** The last card the player selected. */
  card: Card | null;
  undo: UndoState | null;
  stats: { visible: boolean; toggle: () => void };
  /** Asks first; missing for who can't give up (a replay, a watcher). */
  onSurrender?: () => void;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  useDialogFocus(sheet);
  useEffect(() => bindEscapeToCancel(document, close), [close]);
  useEffect(() => {
    const onDecision = ({ open }: { open: boolean }) => { if (open) close(); };
    duel.events.on(LOCAL_DECISION_EVENT, onDecision);
    duel.events.on("set-ui-menu", close);
    return () => {
      duel.events.off(LOCAL_DECISION_EVENT, onDecision);
      duel.events.off("set-ui-menu", close);
    };
  }, [duel, close]);

  // What the picked mode does, once it was changed here.
  const [explain, setExplain] = useState(false);
  const stops = duel.chainStops;
  const mode = stops && (duel.continuousAccept ? "off" : stops.value);

  /** A row that leads elsewhere. */
  const go = (action: () => void) => () => { close(); action(); };
  const overlay = (type: string) => go(() => duel.events.dispatch("toggle-ui-menu", { group: "game-overlay", type }));
  const readable = canOpenCardDetail(card) ? card : null;

  const rows: ReactNode = <>
    <Row label="Read card" value={readable?.name ?? "Tap a card first"} disabled={!readable} onClick={go(() => {
      duel.events.dispatch("set-ui-menu", { group: "card-highlight", type: "selected-card-highlight", data: { duel, card: readable } });
    })} />
    <Row label="Duel log" onClick={overlay("duel-log")} />
    {duel.config.gameMode === "REPLAY" && <Row label="Replay controls" onClick={overlay("controls-menu")} />}
    {undo && <Row label="Undo" disabled={!undo.canUndo} onClick={go(undo.undo)} />}
    {undo?.canRedo && <Row label="Redo" onClick={go(undo.redo)} />}
    {stops && mode && <Row label="Chain stops" value={CHAIN_STOP_BADGE[mode]} hint={explain ? CHAIN_STOP_CHOICES.find((c) => c.value === mode)?.hint : undefined} onClick={() => {
      stops.set(nextChainStops(mode));
      setExplain(true);
    }} />}
    <Row label="Card counts" value={stats.visible ? "on" : "off"} aria-pressed={stats.visible} onClick={stats.toggle} />
    <Row label="Settings" onClick={overlay("settings-menu")} />
    {onSurrender && <Row label="Surrender" danger onClick={go(onSurrender)} />}
  </>;

  return <div className="ygo-menu-sheet-backdrop" role="presentation" onMouseDown={stop} onMouseUp={stop} onMouseMove={stop} onClick={(e) => { stop(e); close(); }}>
    <div ref={sheet} className="ygo-menu-sheet" role="dialog" aria-modal="true" aria-label="Menu" tabIndex={-1} onClick={stop}>
      <div className="ygo-menu-sheet-header">
        <span className="ygo-menu-sheet-title">Menu</span>
        <div className="ygo-close ygo-menu-sheet-close" {...clickableProps(close, "Close")}></div>
      </div>
      {rows}
    </div>
  </div>;
}
