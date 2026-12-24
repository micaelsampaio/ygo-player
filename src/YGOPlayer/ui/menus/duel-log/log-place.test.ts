import { describe, expect, it } from "vitest";
import { logPlace, type Box } from "./log-place";

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const column = (root: Box, place: { top: number; bottom: number; right: number }, width: number) =>
  box(root.right - place.right - width, root.top + place.top, width, root.bottom - root.top - place.top - place.bottom);
const touches = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("where the duel log stands (DU-12)", () => {
  it("desktop: below their life points and the folded options, above yours", () => {
    const root = box(0, 0, 1440, 900);
    const theirs = box(1276, 0, 164, 98);
    const yours = box(1276, 706, 164, 96);
    const options = box(1190, 120, 230, 34);
    const place = logPlace(root, 250, { above: [theirs], below: [yours], panels: [options] });
    expect(place).toEqual({ top: 162, bottom: 202, right: 0 });
    for (const other of [theirs, yours, options]) expect(touches(column(root, place, 250), other)).toBe(false);
  });

  it("the panel opened again takes most of the height: the log stands beside it, never over it", () => {
    const root = box(0, 0, 1440, 900);
    const options = box(1190, 120, 230, 460);
    const yours = box(1276, 706, 164, 96);
    const place = logPlace(root, 250, { above: [box(1276, 0, 164, 98)], below: [yours], panels: [options] });
    expect(touches(column(root, place, 250), options)).toBe(false);
    expect(place.right).toBeGreaterThanOrEqual(250);
  });

  it("phone: the plates at the two ends leave the log the middle; a hidden panel takes no room", () => {
    const root = box(0, 0, 390, 844);
    const place = logPlace(root, 250, { above: [box(164, 18, 226, 70)], below: [box(8, 735, 210, 48)], panels: [box(0, 0, 0, 0)] });
    expect(place).toEqual({ top: 96, bottom: 117, right: 0 });
  });

  it("a panel dragged to the other side takes no room", () => {
    const root = box(0, 0, 1440, 900);
    expect(logPlace(root, 250, { above: [], below: [], panels: [box(320, 200, 230, 300)] })).toEqual({ top: 8, bottom: 8, right: 0 });
  });
});
