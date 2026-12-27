/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, propsOf } from "../player-hud/mini-dom.test-helper";
import { BEHIND_MS, PRESSED_MS, SKIP_SHOW_MOVES, SkipToNow } from "./SkipToNow";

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
  const duel = {
    commands: { waiting }, core: { timeScale: 1 }, config, serverActions: { resyncing: false },
    skipToNow: vi.fn(() => { duel.commands.waiting = 0; }),
  };
  const doc = document as any;
  let onVisibility = () => {};
  doc.addEventListener = (name: string, cb: () => void) => { if (name === "visibilitychange") onVisibility = cb; };
  act(() => root.render(<SkipToNow duel={duel as any} />));
  const status = () => findAll(dom.container, (el) => el.getAttribute("role") === "status")[0];
  const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  return {
    duel, pass, status,
    button: () => findAll(dom.container, (el) => el.className === "ygo-skip-to-now")[0],
    said: () => status()?.textContent,
    wait: (n: number) => { duel.commands.waiting = n; pass(300); },
    hide: () => { doc.hidden = true; act(() => onVisibility()); },
    /** The tab shows again, with this many moves missed: nothing but the browser's own event runs. */
    comeBack: (n: number) => { duel.commands.waiting = n; doc.hidden = false; act(() => onVisibility()); },
  };
}
/** Back after a minute away with `n` moves waiting: the button is up. */
function behind(n = 26) {
  const t = show(0);
  t.hide(); t.pass(60_000); t.comeBack(n);
  return t;
}
const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe("SkipToNow", () => {
  it("is there at once after a minute away, says so, and one press catches up", () => {
    const t = show(2);
    t.hide(); t.pass(60_000);
    expect(!!t.button()).toBe(false);
    expect(t.said()).toBe("");
    t.comeBack(26);
    expect(t.button().tagName.toLowerCase()).toBe("button");
    expect(t.said()).toContain("Skip to now button");
    act(() => propsOf(t.button()).onClick(event()));
    expect(t.duel.skipToNow).toHaveBeenCalledTimes(1);
    expect(t.said()).toBe("Skipped to now.");
    t.pass(PRESSED_MS);
    expect(!!t.button()).toBe(false);
  });

  it("not for a player who is watching: 10 cards go to the Graveyard, one entry each", () => {
    const t = show(0);
    for (let n = 14; n >= 0; n--) { t.wait(n); t.pass(100); expect(!!t.button(), `${n} waiting`).toBe(false); }
  });

  it("also after the connection was down", () => {
    const t = show(0);
    t.duel.serverActions.resyncing = true;
    t.pass(5_000);
    t.duel.serverActions.resyncing = false;
    t.pass(1_000);
    t.wait(12);
    expect(!!t.button()).toBe(true);
  });

  it("at once also when the page stood still in the background: no timer ran", () => {
    const t = show(0);
    t.hide(); t.pass(1_000);
    vi.setSystemTime(Date.now() + 30_000);
    t.comeBack(26);
    expect(!!t.button()).toBe(true);
  });

  it("an absence counts for 5 seconds after the return, also when some moves wait all the time", () => {
    const t = behind(3);
    t.pass(4_000); t.wait(12);
    expect(!!t.button()).toBe(true);
    const u = behind(3);
    for (let i = 0; i < 17; i++) u.wait(1 + (i % 3));
    u.wait(12);
    expect(!!u.button()).toBe(false);
  });

  it("nor does one that left nothing waiting", () => {
    const t = behind(0);
    t.pass(6_000);
    t.wait(12);
    expect(!!t.button()).toBe(false);
  });

  it("while watching, only when the board stays behind for long, without a break", () => {
    const t = show(12);
    t.pass(BEHIND_MS - 1_000);
    t.wait(SKIP_SHOW_MOVES - 1);
    t.wait(12);
    t.pass(BEHIND_MS - 1_000);
    expect(!!t.button()).toBe(false);
    t.pass(1_000);
    expect(!!t.button()).toBe(true);
  });

  it("never skips by itself, and goes when the moves have played", () => {
    const t = behind();
    for (let n = 25; n > 1; n--) { t.wait(n); expect(!!t.button()).toBe(true); }
    t.wait(1);
    expect(!!t.button()).toBe(false);
    expect(t.said()).toBe("");
    expect(t.duel.skipToNow).not.toHaveBeenCalled();
  });

  it("a faster game speed needs more of them", () => {
    expect(behind(SKIP_SHOW_MOVES - 1).button()).toBeUndefined();
    expect(!!behind(SKIP_SHOW_MOVES).button()).toBe(true);
    const t = show(0);
    t.duel.core.timeScale = 2;
    t.hide(); t.comeBack(SKIP_SHOW_MOVES * 2 - 1);
    expect(!!t.button()).toBe(false);
    t.wait(SKIP_SHOW_MOVES * 2);
    expect(!!t.button()).toBe(true);
  });

  it("not in a replay (it has its timeline) nor in a duel on one screen (it asks at 0 life points)", () => {
    for (const config of [{ gameMode: "REPLAY" }, { options: { zeroLpPrompt: true } }]) {
      const t = show(26, config);
      t.pass(BEHIND_MS + 1_000);
      expect(!!t.button()).toBe(false);
    }
  });

  it("its keys and clicks stay its own: Space on it does not pass, a click does not pick a card or take the focus", () => {
    const t = behind();
    // Also the second tap of a double tap, on the button that was pressed.
    for (let tap = 1; tap <= 2; tap++) {
      const props = propsOf(t.button());
      for (const name of ["onKeyDown", "onPointerDown", "onMouseDown", "onMouseUp", "onMouseMove", "onClick"]) {
        const e = event();
        act(() => props[name](e));
        expect(e.stopPropagation, name).toHaveBeenCalled();
        expect(e.preventDefault).toHaveBeenCalledTimes(name === "onMouseDown" ? 1 : 0);
      }
      expect(t.duel.skipToNow).toHaveBeenCalledTimes(1);
      expect(t.button().getAttribute("aria-disabled")).toBe("true");
      t.wait(3);
    }
  });

  it("the focus of a keyboard press stays in the duel, unless something else took it", () => {
    const t = behind();
    t.button().focus();
    act(() => propsOf(t.button()).onClick(event()));
    expect((document as any).activeElement === t.button()).toBe(true);
    t.pass(PRESSED_MS);
    expect((document as any).activeElement === t.status()).toBe(true);
    expect(t.status().getAttribute("tabindex")).toBe("-1");

    t.hide(); t.comeBack(26);
    t.button().focus();
    act(() => propsOf(t.button()).onClick(event()));
    dom.container.focus();
    t.pass(PRESSED_MS);
    expect((document as any).activeElement === dom.container).toBe(true);
  });

  it("is 44 px high for a finger", () => {
    expect(readFileSync(new URL("./style.css", import.meta.url), "utf8")).toMatch(/\.ygo-skip-to-now \{[^}]*min-height: 44px/);
  });
});
