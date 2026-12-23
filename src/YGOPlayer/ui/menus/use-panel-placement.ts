import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { clampPanelPosition } from "./panel-position";
import { safeGetItem, safeSetItem } from "../../scripts/safe-storage";

const PLACEMENT_KEY = "ygo-assisted-panel";

interface Placement { x: number | null; y: number | null; collapsed: boolean }

/** Another panel's own spot: its storage key and where it docks until dragged. */
export interface PanelPlacementOptions {
  key?: string;
  docked?: { desktop: CSSProperties; mobile: CSSProperties };
  /** Folded while this is true (the duel log needs its column), unless opened again by hand; then as before. */
  foldWhile?: boolean;
}

function loadPlacement(key: string): Placement {
  try {
    const raw = safeGetItem(key);
    if (raw) return { x: null, y: null, collapsed: false, ...JSON.parse(raw) };
  } catch { /* unreadable value — fall back to the docked default */ }
  return { x: null, y: null, collapsed: false };
}

function savePlacement(key: string, p: Placement) {
  safeSetItem(key, JSON.stringify(p));
}

/** Drag-by-header + collapse, remembered per browser, so the panel can be
 * moved off whatever it's covering (duel log, controls, a card). Until
 * the user drags it, it stays docked on the right between the HUDs. On
 * the mobile layout it starts collapsed every duel (whatever was stored),
 * since expanded it would cover a large part of the board. So does
 * `startCollapsed` (Master Duel style, where the cards and dialogs carry the game). */
export function usePanelPlacement(panelRef: { current: HTMLDivElement | null }, isMobileLayout: boolean, startCollapsed = false, opts: PanelPlacementOptions = {}) {
  const storageKey = opts.key ?? PLACEMENT_KEY;
  const [placement, setPlacement] = useState<Placement>(() => loadPlacement(storageKey));
  const [sessionCollapsed, setSessionCollapsed] = useState(true);
  const foldWhile = !!opts.foldWhile;
  const [foldedNow, setFoldedNow] = useState<boolean | null>(foldWhile ? true : null);
  const [foldSeen, setFoldSeen] = useState(foldWhile);
  if (foldSeen !== foldWhile) {
    setFoldSeen(foldWhile);
    setFoldedNow(foldWhile ? true : null);
  }
  // Collapsed state that isn't remembered: it starts collapsed every duel.
  const perDuel = isMobileLayout || startCollapsed;
  const placementRef = useRef(placement);
  placementRef.current = placement;

  const update = (next: Placement) => { setPlacement(next); savePlacement(storageKey, next); };

  // A stored position from a wider window can sit off-screen — pull it back
  // in on mount and whenever the window resizes. Not persisted: widening the
  // window again should restore the user's original spot.
  useLayoutEffect(() => {
    const clamp = () => {
      const panel = panelRef.current;
      const parent = panel?.offsetParent as HTMLElement | null;
      const { x, y } = placementRef.current;
      if (!panel || !parent || x === null || y === null) return;
      const next = clampPanelPosition({ x, y }, panel.getBoundingClientRect(), parent.getBoundingClientRect());
      if (next.x !== x || next.y !== y) setPlacement({ ...placementRef.current, ...next });
    };
    clamp();
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, [panelRef, isMobileLayout]);

  const onHeaderPointerDown = (e: { clientX: number; clientY: number; button: number; preventDefault(): void; stopPropagation(): void }) => {
    const panel = panelRef.current;
    const parent = panel?.offsetParent as HTMLElement | null;
    if (!panel || !parent || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const panelRect = panel.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const grabX = e.clientX - panelRect.left;
    const grabY = e.clientY - panelRect.top;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      moved = true;
      const { x, y } = clampPanelPosition(
        { x: ev.clientX - parentRect.left - grabX, y: ev.clientY - parentRect.top - grabY },
        panelRect,
        parentRect,
      );
      setPlacement({ ...placementRef.current, x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) savePlacement(storageKey, placementRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const { x, y } = placement;
  const style: CSSProperties = x === null || y === null
    ? opts.docked
      ? (isMobileLayout ? opts.docked.mobile : opts.docked.desktop)
      : dockedPanelStyle(isMobileLayout)
    : { top: y, left: x, right: "auto", maxHeight: isMobileLayout ? "45%" : `calc(100% - ${y + 20}px)` };

  const collapsed = foldedNow !== null ? foldedNow : perDuel ? sessionCollapsed : placement.collapsed;

  return {
    style,
    collapsed,
    toggleCollapsed: () => {
      if (foldedNow !== null) setFoldedNow(!foldedNow);
      else if (perDuel) setSessionCollapsed((value) => !value);
      else update({ ...placementRef.current, collapsed: !placementRef.current.collapsed });
    },
    resetPosition: () => update({ ...placementRef.current, x: null, y: null }),
    onHeaderPointerDown,
  };
}

/**
 * Desktop player HUD height (player-hud/style.css: 5px padding, the ~22px turn chip and its 4px
 * gap, the 74px avatar row, 5px padding): the opponent's sits flush top, yours 100px off the bottom.
 */
export const DESKTOP_HUD_HEIGHT = 112;
const DESKTOP_LOCAL_HUD_BOTTOM = 100;
const HUD_GAP = 8;

/**
 * Where a panel docks when nobody moved it. Desktop: on the right between the two player HUDs,
 * below the opponent's whole plate (its LP was covered by a top of 98px, R-82). Mobile: below
 * the scaled-down opponent HUD, kept narrow so the board stays visible.
 */
export function dockedPanelStyle(isMobileLayout: boolean): CSSProperties {
  if (isMobileLayout) return { top: 90, left: "auto", right: 12, maxHeight: "45%" };
  const top = DESKTOP_HUD_HEIGHT + HUD_GAP;
  const below = DESKTOP_LOCAL_HUD_BOTTOM + DESKTOP_HUD_HEIGHT + HUD_GAP;
  return { top, left: "auto", right: 20, maxHeight: `calc(100% - ${top + below}px)` };
}
