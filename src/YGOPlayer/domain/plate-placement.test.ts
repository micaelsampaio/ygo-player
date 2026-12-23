import { describe, expect, it } from "vitest";
import { placePlates, PLATE_LINE_HEIGHT, PLATE_STACK_HEIGHT, type PlateBoard, type PlatePlace, type ScreenRect } from "./plate-placement";

const rect = (left: number, top: number, right: number, bottom: number): ScreenRect => ({ left, top, right, bottom });

/** The board as measured in a running duel (six cards wide hands, all zones, decks and piles). */
const BOARDS: Record<string, PlateBoard & { decks: ScreenRect[] }> = {
  "390x664": { width: 390, height: 664, mobile: true, board: rect(-8, 136, 398, 528), ownHand: rect(62, 521, 329, 589), otherHand: rect(74, 75, 316, 143), decks: [rect(-8, 469, 50, 528), rect(340, 469, 398, 528), rect(-8, 136, 50, 195), rect(340, 136, 398, 195)] },
  "360x640": { width: 360, height: 640, mobile: true, board: rect(-7, 139, 367, 501), ownHand: rect(58, 493, 302, 555), otherHand: rect(69, 85, 291, 147), decks: [rect(-7, 447, 47, 501), rect(313, 447, 367, 501), rect(313, 139, 367, 193)] },
  "390x844": { width: 390, height: 844, mobile: true, board: rect(-7, 227, 397, 617), ownHand: rect(68, 602, 322, 666), otherHand: rect(80, 178, 310, 242), decks: [rect(-7, 559, 51, 617), rect(339, 227, 397, 285)] },
  "430x932": { width: 430, height: 932, mobile: true, board: rect(-8, 251, 438, 681), ownHand: rect(75, 664, 355, 735), otherHand: rect(88, 197, 342, 268), decks: [rect(-8, 617, 56, 681), rect(374, 251, 438, 315)] },
  "844x390": { width: 844, height: 390, mobile: true, board: rect(208, -11, 636, 401), ownHand: rect(252, 338, 594, 427), otherHand: rect(268, -36, 577, 52), decks: [rect(208, 339, 270, 401), rect(574, 339, 636, 401), rect(574, -11, 636, 51)] },
  "1440x900": { width: 1440, height: 900, mobile: false, board: rect(404, 33, 1268, 867), ownHand: rect(516, 802, 1168, 970), otherHand: rect(546, -68, 1136, 98), decks: [rect(1142, 742, 1268, 867), rect(1142, 33, 1268, 158)] },
  "768x1024": { width: 768, height: 1024, mobile: true, board: rect(-17, 125, 785, 899), ownHand: rect(104, 912, 666, 1057), otherHand: rect(131, -31, 639, 112), decks: [rect(-17, 783, 98, 899), rect(670, 125, 785, 241)] },
};

/** The plate's box; a column's height is what its rows need, with the turn on two lines. */
function boxOf(p: PlatePlace, b: PlateBoard): ScreenRect {
  const height = p.shape === "line" ? PLATE_LINE_HEIGHT : p.shape === "stack" ? PLATE_STACK_HEIGHT : 50 + Math.ceil(p.lpSize * 1.1);
  const top = p.edge === "top" ? p.offset : b.height - p.offset - height;
  return rect(p.left, top, p.left + p.width, top + height);
}
const touch = (a: ScreenRect, b: ScreenRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("placePlates (DU-32): a plate never lies on a card", () => {
  for (const [size, b] of Object.entries(BOARDS)) {
    it(size, () => {
      const { own, other } = placePlates(b);
      for (const plate of [own, other]) {
        const box = boxOf(plate, b);
        for (const cards of [b.ownHand, b.otherHand, ...b.decks]) expect(touch(box, cards), `${JSON.stringify(box)} on ${JSON.stringify(cards)}`).toBe(false);
        // On the screen, whole.
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(b.width);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.bottom).toBeLessThanOrEqual(b.height);
      }
      expect(touch(boxOf(own, b), boxOf(other, b))).toBe(false);
    });
  }

  it("a phone held upright: your plate under your hand, left of the round button and the Draw button", () => {
    const { own } = placePlates(BOARDS["390x664"]);
    expect(own).toMatchObject({ shape: "stack", left: 8, edge: "bottom" });
    expect(own.left + own.width).toBeLessThanOrEqual(390 - 72 - 88);
    // With room to spare it keeps the place it had.
    expect(placePlates(BOARDS["390x844"]).own.offset).toBe(64);
    expect(placePlates(BOARDS["390x844"]).other.offset).toBe(20);
  });

  it("a phone held sideways: yours bottom left, theirs top right", () => {
    const { own, other } = placePlates(BOARDS["844x390"]);
    expect(own).toMatchObject({ shape: "column", left: 8, edge: "bottom" });
    expect(other).toMatchObject({ shape: "column", edge: "top" });
    expect(other.left).toBeGreaterThan(636);
  });

  it("a replay on a phone keeps its row of buttons free under the plate", () => {
    const { own } = placePlates({ ...BOARDS["390x664"], bottomBar: 48 });
    expect(own.shape).toBe("line");
    expect(own.offset).toBeGreaterThanOrEqual(48);
    expect(664 - own.offset - PLATE_LINE_HEIGHT).toBeGreaterThanOrEqual(589 - 1);
  });

  it("a very small screen (200 % zoom): one row under the hand, not on it", () => {
    const { own } = placePlates({ width: 195, height: 332, mobile: true, board: rect(-4, 68, 199, 264), ownHand: rect(31, 260, 165, 294), otherHand: rect(37, 38, 158, 72) });
    expect(own.shape).toBe("line");
    expect(332 - own.offset - PLATE_LINE_HEIGHT).toBeGreaterThanOrEqual(294);
  });
});
