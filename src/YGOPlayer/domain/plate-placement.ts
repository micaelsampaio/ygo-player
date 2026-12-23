/**
 * Where the two players' plates (name, turn, life points) go so that they never lie on a card.
 * Pure geometry: the caller measures the board as it stands on the screen (ui/components/
 * player-hud/use-plate-placement.ts) and draws the plates where this puts them.
 */

export interface ScreenRect { left: number; top: number; right: number; bottom: number }

export interface PlateBoard {
  width: number;
  height: number;
  /** The phone layout: no side panel, round buttons on the left edge and bottom right. */
  mobile: boolean;
  /** Everything on the field: zones, decks, Graveyards, banished cards. */
  board: ScreenRect;
  /** The two hands at their widest (the board draws no wider hand than that). */
  ownHand: ScreenRect;
  otherHand: ScreenRect;
  /** Room kept free at the bottom edge (a replay's Play / Prev / Next on a phone). */
  bottomBar?: number;
}

/**
 * "column": beside the board, as tall as it likes. "stack": three short rows above or under a hand.
 * "line": one row, where there is no more room than that.
 */
export type PlateShape = "column" | "stack" | "line";

export interface PlatePlace {
  shape: PlateShape;
  /** Distance from the left edge. */
  left: number;
  width: number;
  /** From the top edge (the opponent's plate) or from the bottom edge (your own). */
  edge: "top" | "bottom";
  offset: number;
  /** Beside a narrow board there is no room for the round initial. */
  avatar: boolean;
  /** Font size of the life points, in px. */
  lpSize: number;
}

export const PLATE_STACK_HEIGHT = 68;
export const PLATE_LINE_HEIGHT = 26;
const MAX_WIDTH = 218;
const MIN_WIDTH = 88;
const AVATAR_WIDTH = 150;
const GAP = 4;
const SIDE = 8;
/** The desktop's round buttons in the bottom right corner stay under your plate. */
const DESKTOP_OWN_BOTTOM = 100;
/** A phone's round button bottom right, and the Draw button left of it. */
const MOBILE_BUTTON = 64;
const MOBILE_DRAW = 96;
/** Where a phone's plate sits when there is room to spare. */
const MOBILE_OWN_BOTTOM = 64;
const MOBILE_OTHER_TOP = 20;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** A plate beside the board, between `from` and `to`; null when the gap is too narrow. */
function column(from: number, to: number, edge: PlatePlace["edge"], offset: number, side = SIDE): PlatePlace | null {
  const room = Math.floor(to - from) - 2 * side;
  if (room < MIN_WIDTH) return null;
  const width = Math.min(room, MAX_WIDTH);
  // Against the screen's edge, away from the board.
  const left = from <= 0 ? side : Math.floor(to) - side - width;
  return { shape: "column", left, width, edge, offset, avatar: width >= AVATAR_WIDTH, lpSize: Math.round(clamp(width * 0.21, 22, 38)) };
}

/** A plate in the strip between a hand and the screen's edge; null when even one row doesn't fit. */
function strip(room: number, place: { from: number; to: number; edge: PlatePlace["edge"]; spare: number; keep: number; alignRight: boolean }, force = false): PlatePlace | null {
  const { from, to, edge, spare, keep, alignRight } = place;
  const stack = room >= PLATE_STACK_HEIGHT + GAP;
  if (!stack && room < PLATE_LINE_HEIGHT && !force) return null;
  const height = stack ? PLATE_STACK_HEIGHT : PLATE_LINE_HEIGHT;
  const width = Math.floor(Math.max(0, Math.min(stack ? MAX_WIDTH : 330, to - from)));
  const offset = keep + clamp(room - height - GAP, 0, spare);
  return {
    shape: stack ? "stack" : "line",
    left: Math.floor(alignRight ? to - width : from),
    width, edge, offset, avatar: stack && width >= AVATAR_WIDTH, lpSize: stack ? 27 : 18,
  };
}

function ownPlate(b: PlateBoard): PlatePlace {
  const keep = b.bottomBar ?? 0;
  const under = b.height - b.ownHand.bottom - keep;
  const boardRight = Math.max(b.board.right, b.ownHand.right);
  const stripTo = b.width - SIDE - MOBILE_BUTTON;
  const underHand = (force = false) => strip(under, {
    from: SIDE, to: under >= PLATE_STACK_HEIGHT + GAP ? stripTo - MOBILE_DRAW : stripTo, edge: "bottom", spare: MOBILE_OWN_BOTTOM, keep, alignRight: false,
  }, force);
  if (!b.mobile) return column(boardRight, b.width, "bottom", DESKTOP_OWN_BOTTOM) ?? underHand(true)!;
  return (under >= PLATE_STACK_HEIGHT + GAP ? underHand() : null)
    ?? column(0, Math.min(b.board.left, b.ownHand.left), "bottom", keep + GAP)
    // Beside the hand, under the deck in the corner (a tablet held upright).
    ?? (b.height - b.board.bottom >= PLATE_STACK_HEIGHT + 2 * GAP + keep ? column(0, b.ownHand.left, "bottom", keep + GAP, GAP) : null)
    ?? underHand(true)!;
}

function otherPlate(b: PlateBoard): PlatePlace {
  const over = b.otherHand.top;
  const boardRight = Math.max(b.board.right, b.otherHand.right);
  const overHand = (force = false) => strip(over, { from: SIDE, to: b.width - SIDE, edge: "top", spare: MOBILE_OTHER_TOP, keep: 0, alignRight: true }, force);
  if (!b.mobile) return column(boardRight, b.width, "top", SIDE) ?? overHand(true)!;
  return (over >= PLATE_STACK_HEIGHT + GAP ? overHand() : null)
    ?? column(boardRight, b.width, "top", GAP)
    ?? (b.board.top >= PLATE_STACK_HEIGHT + 2 * GAP ? column(b.otherHand.right, b.width, "top", GAP, GAP) : null)
    ?? overHand(true)!;
}

export function placePlates(b: PlateBoard): { own: PlatePlace; other: PlatePlace } {
  return { own: ownPlate(b), other: otherPlate(b) };
}
