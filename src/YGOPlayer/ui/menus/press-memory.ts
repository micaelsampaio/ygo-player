/**
 * When the click or key being handled now was pressed down, and where. A question can come up between
 * the two presses of a slow double click, or while a key is held: such a press was not meant for it.
 */

/** A second press this soon after an answer, on the same spot, belongs to the double click that gave it. */
export const SECOND_PRESS_MS = 700;
/** "The same spot" is the button that was pressed; on the board, which has none, this far around the press. */
const SAME_SPOT_PX = 20;
/** The click a key makes on a button comes right after its keydown (Enter) or keyup (Space). */
const KEY_CLICK_MS = 50;

const MODIFIERS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]);

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
type Press = { at: number; x?: number; y?: number };
type InputEvent = Pick<Event, "type" | "timeStamp"> & { repeat?: boolean; detail?: number; clientX?: number; clientY?: number; key?: string; target?: EventTarget | null };
type Target = Pick<Window, "addEventListener" | "removeEventListener">;

export class PressMemory {
  private pointer: Press | null = null;
  private key: Press | null = null;
  /** The last keydown (a held key repeats it) or keyup. A click long after it is no key's: a keyup can get lost (Alt+Tab). */
  private keySeenAt = -Infinity;
  private answer: { at: number; box: Box } | null = null;

  /** Before any handler of the page: a press is known by the time something answers with it. */
  listen(target: Target): () => void {
    const note = (e: Event) => this.note(e as InputEvent);
    const types = ["pointerdown", "keydown", "keyup"];
    types.forEach((type) => target.addEventListener(type, note, true));
    return () => types.forEach((type) => target.removeEventListener(type, note, true));
  }

  note(e: InputEvent) {
    if (e.type === "pointerdown") { this.pointer = { at: e.timeStamp, x: e.clientX, y: e.clientY }; return; }
    if (e.key !== undefined && MODIFIERS.has(e.key)) return;
    this.keySeenAt = e.timeStamp;
    // A held key sends more keydowns: it is still the first press.
    if (e.type === "keydown" && !e.repeat) this.key = { at: e.timeStamp };
  }

  /** The press behind `e`; the event itself when none is known (an assistive tool's click). */
  private pressOf(e: InputEvent): Press {
    const own = { at: e.timeStamp };
    if (e.type.startsWith("key")) return this.key ?? own;
    const byKey = e.type === "click" && e.detail === 0;
    if (byKey) return this.key && e.timeStamp - this.keySeenAt < KEY_CLICK_MS ? this.key : own;
    return this.pointer ?? own;
  }

  /** The event handled now answers a question. Null: nobody pressed anything (a phase that passes by itself). */
  answered(e: InputEvent | null | undefined) {
    const { x, y } = e ? this.pressOf(e) : {} as Partial<Press>;
    if (!e || x === undefined || y === undefined) { this.answer = null; return; }
    const button = (e.target as Partial<Element> | null | undefined)?.closest?.("button");
    this.answer = { at: e.timeStamp, box: button?.getBoundingClientRect() ?? { left: x - SAME_SPOT_PX, right: x + SAME_SPOT_PX, top: y - SAME_SPOT_PX, bottom: y + SAME_SPOT_PX } };
  }

  /** The answer was refused: pressing again is a new try. */
  refused() { this.answer = null; }

  /** Whether `e` was pressed before `shownAt`. */
  beganBefore(e: InputEvent | null | undefined, shownAt: number): boolean {
    return !!e && this.pressOf(e).at < shownAt;
  }

  /** Where `e` was pressed when it is the second press of a double click that answered already, else null. */
  second(e: InputEvent | null | undefined): { x: number; y: number } | null {
    if (!e) return null;
    const { at, x, y } = this.pressOf(e);
    const { answer } = this;
    if (!answer || x === undefined || y === undefined || at - answer.at >= SECOND_PRESS_MS) return null;
    const { left, right, top, bottom } = answer.box;
    return x >= left && x <= right && y >= top && y <= bottom ? { x, y } : null;
  }
}
