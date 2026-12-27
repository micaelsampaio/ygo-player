import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType, YGOCommandScope } from "ygo-core";
import { YGODuel } from "../../core/YGODuel";
import { findAll, installMiniDom, propsOf, type MiniElement } from "../components/player-hud/mini-dom.test-helper";
import { BottomRightActions } from "./bottom-right-actions";
import { ControlsMenu } from "./controls-menu";
import { GameTimelineControls } from "./menu-panel/components/timeline-controls";

/**
 * Space after a button was used: the duel's real shortcuts and the real buttons, in a page that
 * gives the focus and presses a focused button as a browser does.
 */

const isButton = { [Symbol.hasInstance]: (el: unknown) => (el as MiniElement | null)?.tagName === "button" };
class Key { constructor(public key: string, public code: string) {} getModifierState() { return false; } }

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let keydown: ((e: Key) => void)[];
beforeEach(() => {
  vi.stubGlobal("HTMLInputElement", class {}); vi.stubGlobal("HTMLElement", class {}); vi.stubGlobal("HTMLSelectElement", class {});
  vi.stubGlobal("HTMLButtonElement", isButton); vi.stubGlobal("KeyboardEvent", Key);
  dom = installMiniDom();
  keydown = [];
  Object.assign(window, { addEventListener: (type: string, cb: never) => { if (type === "keydown") keydown.push(cb); } });
});
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.unstubAllGlobals(); });

function open(what: "buttons" | "controls" | "timeline", gameMode = "EDITOR", more: object = {}) {
  const controls = { previousCommand: vi.fn(), nextCommand: vi.fn(), play: vi.fn(), pause: vi.fn() };
  const continueRow = vi.fn(() => true);
  const move = { scope: YGOCommandScope.GAME };
  const duel = Object.assign(Object.create(YGODuel.prototype), {
    client: { type: YGOClientType.PLAYER }, config: { gameMode },
    core: { timeScale: 1 }, settings: { setGameSpeed: vi.fn() },
    events: { on: () => {}, off: () => {}, dispatch: vi.fn() },
    commands: { isPlaying: () => false, getState: () => undefined },
    assistController: { spaceAction: continueRow },
    serverActions: { controls },
    ygo: { options: { botDuel: true }, hasPrevCommand: () => true, hasNextCommand: () => true, commands: { index: 0, length: 2, at: () => move, toArray: () => [move, move] } },
    ...more,
  });
  duel.createShortcuts();
  root = createRoot(dom.container as never);
  act(() => root.render(
    what === "buttons" ? <BottomRightActions duel={duel} isMobileLayout={false} menuOpen={false} setMenuOpen={() => {}} />
      : what === "controls" ? <ControlsMenu duel={duel} /> : <GameTimelineControls duel={duel} />));
  return { controls, continueRow };
}

const buttons = () => findAll(dom.container as never, (el) => el.tagName === "button" && !el.hasAttribute("disabled"));
const name = (el: MiniElement) => el.getAttribute("aria-label") ?? el.textContent;
const button = (label: string) => buttons().find((el) => name(el) === label)!;
/** The focused button's name; null when no button has the focus. (Names, as a failed match on elements prints the whole page.) */
const focused = () => { const el = document.activeElement as unknown as MiniElement; return el.tagName === "button" ? name(el) : null; };
const click = (el: MiniElement) => act(() => { propsOf(el).onClick({ target: el, preventDefault() {}, stopPropagation() {} }); });
const mouseClick = (el: MiniElement) => {
  let focuses = true;
  propsOf(el).onMouseDown?.({ target: el, preventDefault() { focuses = false; }, stopPropagation() {} });
  if (focuses) el.focus();
  click(el);
};
const press = (key: " " | "Enter") => {
  keydown.forEach((cb) => cb(new Key(key, key === " " ? "Space" : "Enter")));
  const label = focused();
  if (label !== null) click(button(label));
};

it("the Redo button, which goes with the last redo, moves no other button when it goes", () => {
  open("buttons", "EDITOR", { chainStops: { value: "auto", set: vi.fn() } });
  // The row stands at the right edge: what is left of a button moves with it.
  expect(buttons().map(name).indexOf("Redo")).toBe(0);
  expect(buttons().length).toBeGreaterThan(3);
});

describe.each([["Undo", "previousCommand"], ["Redo", "nextCommand"]] as const)("%s", (label, command) => {
  it("clicked with the mouse leaves Space to Continue", () => {
    const { controls, continueRow } = open("buttons");
    mouseClick(button(label));
    press(" ");
    expect(controls[command]).toHaveBeenCalledTimes(1);
    expect(continueRow).toHaveBeenCalledTimes(1);
    expect(controls.play).not.toHaveBeenCalled();
  });

  it.each([" ", "Enter"] as const)("reached with Tab is pressed by %j, and only that, and keeps the focus", (key) => {
    const { controls, continueRow } = open("buttons");
    // The panel leaves Space to a focused button.
    continueRow.mockReturnValue(false);
    button(label).focus();
    press(key); press(key);
    expect(controls[command]).toHaveBeenCalledTimes(2);
    expect(controls.play).not.toHaveBeenCalled();
    expect(focused()).toBe(label);
  });
});

it.each([
  ["buttons", "EDITOR", 4],
  ["buttons", "REPLAY", 3],
  ["controls", "REPLAY", 7],
  ["timeline", "REPLAY", 3],
] as const)("no button of the %s (%s) keeps the focus after a mouse click", (what, gameMode, count) => {
  open(what, gameMode);
  const all = buttons();
  expect(all.length).toBe(count);
  for (const el of all) {
    mouseClick(el);
    expect(focused()).toBeNull();
  }
});
