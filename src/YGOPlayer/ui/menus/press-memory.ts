/**
 * When the click or key being handled now was pressed down, and where. A question can come up between
 * the two presses of a slow double click, or while a key is held: such a press was not meant for it.
 */

/** A second press this soon after an answer, on the same spot, belongs to the double click that gave it. */
export const SECOND_PRESS_MS = 700;
/** How far a finger or a mouse moves between two presses "on the same spot". */
const SAME_SPOT_PX = 40;
/** The click of a button pressed with Space comes right after the key is up. */
const KEY_CLICK_MS = 50;

type Press = { at: number; x?: number; y?: number };
type InputEvent = Pick<Event, "type" | "timeStamp"> & { repeat?: boolean; detail?: number; clientX?: number; clientY?: number };
type Target = Pick<Window, "addEventListener" | "removeEventListener">;

export class PressMemory {
  private pointer: Press | null = null;
  private key: Press | null = null;
  private keyUpAt = Infinity;
  private answer: Press | null = null;

  /** Before any handler of the page: a press is known by the time something answers with it. */
  listen(target: Target): () => void {
    const note = (e: Event) => this.note(e as InputEvent);
    const types = ["pointerdown", "keydown", "keyup"];
    types.forEach((type) => target.addEventListener(type, note, true));
    return () => types.forEach((type) => target.removeEventListener(type, note, true));
  }

  note(e: InputEvent) {
    if (e.type === "pointerdown") this.pointer = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    else if (e.type === "keyup") this.keyUpAt = e.timeStamp;
    // A held key sends more of these: it is still the first press.
    else if (!e.repeat) { this.key = { at: e.timeStamp }; this.keyUpAt = Infinity; }
  }

  /** The press behind `e`; the event itself when none is known (an assistive tool's click). */
  private pressOf(e: InputEvent): Press {
    const own = { at: e.timeStamp };
    if (e.type.startsWith("key")) return this.key ?? own;
    const byKey = e.type === "click" && e.detail === 0;
    if (byKey) return this.key && e.timeStamp - this.keyUpAt < KEY_CLICK_MS ? this.key : own;
    return this.pointer ?? own;
  }

  /** The event handled now answers a question. Null: nobody pressed anything (a phase that passes by itself). */
  answered(e: InputEvent | null | undefined) {
    if (!e) { this.answer = null; return; }
    const { x, y } = this.pressOf(e);
    this.answer = { at: e.timeStamp, x, y };
  }

  /** Whether `e` was pressed before `shownAt`, or is the second press of a double click that answered already. */
  isLeftOver(e: InputEvent | null | undefined, shownAt: number): boolean {
    if (!e) return false;
    const press = this.pressOf(e);
    if (press.at < shownAt) return true;
    const { answer } = this;
    if (!answer || answer.x === undefined || answer.y === undefined || press.x === undefined || press.y === undefined) return false;
    return press.at - answer.at < SECOND_PRESS_MS && Math.hypot(press.x - answer.x, press.y - answer.y) <= SAME_SPOT_PX;
  }
}
