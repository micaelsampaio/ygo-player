/**
 * The hand's draw layers (item 53). Hand cards are coplanar, so which card covers which was left to
 * three.js's tie-breaks, and a highlight frame drew over the whole hand. Each card now gets its own
 * layer, left to right on screen (the card to the right covers the one before it, as the fan
 * reads), every other order kept free for that card's frame (frameRenderOrder: card + 1), so a
 * frame sits between its card and the next one up and never crosses a neighbour.
 */
export const HAND_STACK_BASE = 20;
/** The layer of the card in on-screen slot `slot` (0 = leftmost). */
export const handStackOrder = (slot: number): number => HAND_STACK_BASE + Math.max(0, slot) * 2;
/** A hovered / selected (raised) card: above the whole hand, its frame with it. */
export const HAND_RAISED_ORDER = 400;
/** A card being dragged out of the hand: above everything in the hand. */
export const HAND_DRAG_ORDER = 420;
