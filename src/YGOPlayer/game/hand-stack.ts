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

/**
 * The draw order alone left the cards coplanar, and with antialiasing the lower card's edge
 * still showed through the card above it as a faint line (depth ties per MSAA sample). So each
 * layer also sits a little nearer the camera: more than a card's thickness (CARD_DEPTH 0.02),
 * so the card above is in front of the whole card below it.
 */
export const HAND_LAYER_Z = 0.03;
export const handLayerZ = (slot: number): number => Math.max(0, slot) * HAND_LAYER_Z;
/** A raised card's lift toward the camera: in front of a hand of up to 20 cards. */
export const HAND_RAISED_Z = 0.6;
/** A hand frame's offset from its card's centre: past its own face (+0.01), behind the next card's back (+0.02). */
export const HAND_FRAME_Z = 0.015;
