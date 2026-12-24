/** Where the duel log's column goes: clear of both life point plates and of the options panel. */

export interface Box { left: number; right: number; top: number; bottom: number }

/** The log's top, bottom and right edges, as distances inside the player. */
export interface LogPlace { top: number; bottom: number; right: number }

const GAP = 8;
/** Less room than this can't show a row and its turn: the column then stands beside the panels. */
const MIN_HEIGHT = 180;

/**
 * `above`: the plates and panels at the top of the log's side; `below`: those at the bottom (all in
 * page coordinates, like `root`). A plate on the other side of the screen takes no room.
 */
export function logPlace(root: Box, width: number, plates: { above: Box[]; below: Box[]; panels: Box[] }): LogPlace {
  const column = (right: number) => {
    const edge = { left: root.right - right - width, right: root.right - right };
    const over = (box: Box) => box.right > edge.left && box.left < edge.right && box.bottom > box.top;
    const middle = (root.top + root.bottom) / 2;
    const above = [...plates.above, ...plates.panels.filter((p) => p.top < middle)].filter(over);
    const below = [...plates.below, ...plates.panels.filter((p) => p.top >= middle)].filter(over);
    const top = above.length ? Math.max(...above.map((b) => b.bottom)) - root.top + GAP : GAP;
    const bottom = below.length ? root.bottom - Math.min(...below.map((b) => b.top)) + GAP : GAP;
    return { top: Math.round(top), bottom: Math.round(bottom), right: Math.round(right) };
  };
  const fits = (place: LogPlace) => root.bottom - root.top - place.top - place.bottom >= MIN_HEIGHT;
  const docked = column(0);
  if (fits(docked)) return docked;
  const inWay = [...plates.above, ...plates.below, ...plates.panels].filter((b) => b.right > root.right - width && b.bottom > b.top);
  const beside = column(Math.max(0, ...inWay.map((b) => root.right - b.left)) + GAP);
  return fits(beside) && beside.right + width <= root.right - root.left ? beside : docked;
}
