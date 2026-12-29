import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, propsOf } from "../components/player-hud/mini-dom.test-helper";
import { PRESS_AGAIN } from "./press-again";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { panelDuel } from "./assisted-options-panel.test-helper";
import { SECOND_PRESS_MS } from "./press-memory";

/** The press that answered a question, or a key still held from it, does not answer the next one, which shows right away. */

const chain = (code: number) => ({
  available: true, pending: "chain",
  respond: { activatable: [{ code, ctrl: 0, loc: 2, seq: 0 }], canPass: true, forced: false, chainLength: 0, responding: false, chain: [] },
});
type Input = { type: string; timeStamp: number; detail?: number; repeat?: boolean; clientX?: number; clientY?: number; key?: string; target?: unknown };
/** The button every answer here is given with. */
const BOX = { left: 80, right: 220, top: 90, bottom: 125 };

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let listeners: Map<string, ((e: Input) => void)[]>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
  dom = installMiniDom();
  listeners = new Map();
  Object.assign(window, {
    addEventListener: (type: string, fn: (e: Input) => void) => { listeners.set(type, [...listeners.get(type) ?? [], fn]); },
    removeEventListener: (type: string, fn: (e: Input) => void) => { listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)); },
  });
  vi.stubGlobal("HTMLButtonElement", class { });
  vi.stubGlobal("HTMLSelectElement", class { });
});
afterEach(() => { act(() => root?.unmount()); vi.unstubAllGlobals(); dom.restore(); vi.useRealTimers(); });

/** In small steps: the page draws only between them. */
const advance = async (ms: number) => {
  for (let left = ms; left >= 0; left -= 10) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 10)); });
};

/** A page with a question on screen; every answer brings the next one 20 ms later. */
async function mounted() {
  let code = 1;
  const { duel, assist } = panelDuel({ answer: () => chain(code) });
  assist.query = vi.fn(() => new Promise((resolve) => setTimeout(() => resolve(chain(code)), 20)));
  assist.choose = vi.fn(async () => { code++; return { ok: true }; });
  Object.assign(duel.serverActions, { movesReceived: 0 });
  root = createRoot(dom.container as never);
  await act(async () => root.render(<AssistedOptionsPanel duel={duel as never} />));
  await advance(1000);

  const during = async (e: Omit<Input, "timeStamp">, handle: () => void) => {
    const event = { timeStamp: performance.now(), ...e };
    (window as unknown as { event?: Input }).event = event;
    act(() => { (listeners.get(e.type) ?? []).forEach((fn) => fn(event)); handle(); });
    (window as unknown as { event?: Input }).event = undefined;
    await advance(0);
  };
  const passRow = () => findAll(dom.container, (el) => el.tagName === "button" && /Don't respond|Continue|Pass/.test(el.textContent)).at(-1)!;
  const down = (x = 100, y = 100) => during({ type: "pointerdown", clientX: x, clientY: y }, () => { });
  const up = (detail = 1) => during({ type: "click", detail, target: { closest: () => ({ getBoundingClientRect: () => BOX }) } }, () => { const { onClick, disabled } = propsOf(passRow()); if (!disabled) onClick({ detail, stopPropagation() { }, preventDefault() { } }); });
  return {
    answers: () => assist.choose.mock.calls.length,
    refuse: () => assist.choose.mockImplementationOnce(async () => { throw new Error("stale options"); }),
    says: (text: string) => dom.container.textContent.includes(text),
    hold: (key: string, repeat = false) => during({ type: "keydown", key, repeat }, () => { }),
    down, up,
    click: async (x?: number, y?: number, detail?: number) => { await down(x, y); await up(detail); },
    key: (repeat = false) => during({ type: "keydown", repeat }, () => { duel.assistController.spaceAction?.(); }),
    keyUp: () => during({ type: "keyup" }, () => { }),
  };
}

describe("the second press of a slow double click", () => {
  it.each([120, 400, 450, 550, 650, 690])("%i ms after the first answers nothing", async (gap) => {
    const t = await mounted();
    await t.click();
    expect(t.answers()).toBe(1);
    await advance(gap);
    await t.click(104, 97, 2);
    expect(t.answers()).toBe(1);
  });

  it("a finger's second tap a little beside the first neither", async () => {
    const t = await mounted();
    await t.click(100, 100);
    await advance(500);
    await t.click(125, 120);
    expect(t.answers()).toBe(1);
  });

  it("somewhere else it is an answer, as soon as the question could be read", async () => {
    const t = await mounted();
    await t.click(100, 100);
    await advance(450);
    await t.click(100, 130); // the row below, 30 px away
    expect(t.answers()).toBe(2);
  });

  it("is not lost silently: a hint beside it says to press again, until the answer comes", async () => {
    const t = await mounted();
    await t.click();
    await advance(500);
    expect(t.says(PRESS_AGAIN)).toBe(false);
    await t.click();
    expect(t.says(PRESS_AGAIN)).toBe(true);
    await advance(300);
    await t.click();
    expect(t.answers()).toBe(2);
    expect(t.says(PRESS_AGAIN)).toBe(false);
  });

  it("counts at once when the first answer was refused", async () => {
    const t = await mounted();
    t.refuse();
    await t.click();
    await advance(500);
    await t.click();
    expect(t.answers()).toBe(2);
  });

  it("on the same spot too, a moment later", async () => {
    const t = await mounted();
    await t.click();
    await advance(SECOND_PRESS_MS + 10);
    await t.click();
    expect(t.answers()).toBe(2);
  });
});

describe("a press that began before the question was there", () => {
  it("answers nothing, however late it is let go", async () => {
    const t = await mounted();
    await t.click();
    await t.down(300, 100);
    await advance(1500);
    await t.up();
    expect(t.answers()).toBe(1);
    await t.click(300, 100);
    expect(t.answers()).toBe(2);
  });

  it("a held Space answers one question, the next press the next", async () => {
    const t = await mounted();
    await t.key();
    expect(t.answers()).toBe(1);
    for (let i = 0; i < 40; i++) { await advance(50); await t.key(true); }
    expect(t.answers()).toBe(1);
    await t.keyUp();
    await advance(20);
    await t.key();
    expect(t.answers()).toBe(2);
  });

  it("a held Enter on a button answers one question", async () => {
    const t = await mounted();
    const enter = async (repeat: boolean) => { await t.key(repeat); await t.up(0); };
    // The key itself is not Space here: only the click it makes answers.
    await t.keyUp();
    await enter(false);
    const first = t.answers();
    for (let i = 0; i < 40; i++) { await advance(50); await enter(true); }
    expect(t.answers()).toBe(first);
  });

  it("a click made by a tool, without a press, still answers", async () => {
    const t = await mounted();
    await t.up(0);
    expect(t.answers()).toBe(1);
    await advance(500);
    await t.up(0);
    expect(t.answers()).toBe(2);
  });

  it.each<[string, (t: Awaited<ReturnType<typeof mounted>>) => Promise<void>, (t: Awaited<ReturnType<typeof mounted>>) => Promise<void>]>([
    ["whose keyup never came (Alt+Tab), or that is still held", (t) => t.hold("a"), async () => { }],
    ["that only modifies, held and repeating", (t) => t.hold("Shift"), (t) => t.hold("Shift", true)],
  ])("a tool's click answers in spite of a key %s", async (_, before, again) => {
    const t = await mounted();
    await before(t);
    await advance(100);
    await t.up(0);
    expect(t.answers()).toBe(1);
    await advance(600);
    await again(t);
    await t.up(0);
    expect(t.answers()).toBe(2);
  });
});
