/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, propsOf } from "../player-hud/mini-dom.test-helper";
import { SKIP_SHOW_MOVES, SkipToNow, skipShown } from "./SkipToNow";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  dom = installMiniDom();
  root = createRoot(dom.container as never);
});
afterEach(() => {
  act(() => root.unmount());
  dom.restore();
  vi.useRealTimers();
});

function show(waiting: number, config: object = { gameMode: "DUEL" }) {
  const duel = { commands: { waiting }, core: { timeScale: 1 }, config, skipToNow: vi.fn(() => { duel.commands.waiting = 0; }) };
  act(() => root.render(<SkipToNow duel={duel as any} />));
  const button = () => findAll(dom.container, (el) => el.className === "ygo-skip-to-now")[0];
  const said = () => findAll(dom.container, (el) => el.getAttribute("role") === "status")[0]?.textContent;
  const wait = (n: number) => { duel.commands.waiting = n; act(() => { vi.advanceTimersByTime(300); }); };
  return { duel, button, said, wait };
}
const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe("SkipToNow", () => {
  it("shows when many moves wait, says so, and one press catches up", () => {
    const t = show(2);
    expect(t.button()).toBeUndefined();
    expect(t.said()).toBe("");
    t.wait(26);
    expect(t.button().tagName.toLowerCase()).toBe("button");
    expect(t.said()).toContain("Skip to now");
    act(() => propsOf(t.button()).onClick(event()));
    expect(t.duel.skipToNow).toHaveBeenCalledTimes(1);
    expect(t.button()).toBeUndefined();
    expect(t.said()).toBe("");
  });

  it("never skips by itself, and goes when the moves have played", () => {
    const t = show(26);
    for (let n = 25; n > 1; n--) { t.wait(n); expect(t.button()).toBeDefined(); }
    t.wait(1);
    expect(t.button()).toBeUndefined();
    expect(t.duel.skipToNow).not.toHaveBeenCalled();
  });

  it("a faster game speed needs more of them", () => {
    expect(skipShown(false, SKIP_SHOW_MOVES - 1, 1)).toBe(false);
    expect(skipShown(false, SKIP_SHOW_MOVES, 1)).toBe(true);
    expect(skipShown(false, SKIP_SHOW_MOVES, 2)).toBe(false);
    expect(skipShown(false, SKIP_SHOW_MOVES * 2, 2)).toBe(true);
  });

  it("not in a replay (it has its timeline) nor in a duel on one screen (it asks at 0 life points)", () => {
    expect(show(26, { gameMode: "REPLAY" }).button()).toBeUndefined();
    expect(show(26, { options: { zeroLpPrompt: true } }).button()).toBeUndefined();
  });

  it("its keys and clicks stay its own: Space on it does not pass, a click does not pick a card or take the focus", () => {
    const t = show(26);
    const props = propsOf(t.button());
    for (const name of ["onKeyDown", "onPointerDown", "onMouseDown", "onMouseUp", "onMouseMove", "onClick"]) {
      const e = event();
      act(() => props[name](e));
      expect(e.stopPropagation, name).toHaveBeenCalled();
      expect(e.preventDefault).toHaveBeenCalledTimes(name === "onMouseDown" ? 1 : 0);
    }
  });

  it("is 44 px high for a finger", () => {
    expect(readFileSync(new URL("./style.css", import.meta.url), "utf8")).toMatch(/\.ygo-skip-to-now \{[^}]*min-height: 44px/);
  });
});
