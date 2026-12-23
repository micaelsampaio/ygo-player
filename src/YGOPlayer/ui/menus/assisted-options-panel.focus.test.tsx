import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, type MiniElement } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { idle, panelDuel, zone } from "./assisted-options-panel.test-helper";
import { DECLINES, MdPromptDialog } from "./prompt-dialog/PromptDialog";

/** Which questions take the keyboard focus in a bot duel, and that every one of them is announced. */

const myTurn = { ...idle, options: { ...idle.options, summonable: [{ code: 5, ctrl: 0, loc: 2, seq: 0 }] } };
const position = { available: true, pending: "prompt", prompt: { player: 0, msg: 19, kind: "position", code: 5, positions: 5 } };
const yesNo = { available: true, pending: "prompt", prompt: { player: 0, msg: 13, kind: "yesNo" } };

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let answer: unknown;
let assistController: ReturnType<typeof panelDuel>["assistController"];
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeEach(async () => {
  vi.useFakeTimers();
  dom = installMiniDom();
  answer = myTurn;
  const made = panelDuel({ answer: () => answer, options: { botDuel: true } });
  assistController = made.assistController;
  root = createRoot(dom.container as never);
  act(() => root.render(<><textarea /><AssistedOptionsPanel duel={made.duel as never} /></>));
  await advance(3000);
  await press("▸", "mouse", myTurn); // the panel's rows are folded away at first
});
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.useRealTimers(); });

const all = (match: (el: MiniElement) => boolean) => findAll(dom.container as never, match);
const button = (label: string) => all((el) => el.tagName === "button" && el.textContent.includes(label))[0];
const focused = () => (document.activeElement as unknown as MiniElement);
const body = () => document.body as unknown as MiniElement;
const announced = () => all((el) => el.getAttribute("role") === "status" && el.className === "ygo-visually-hidden").map((el) => el.textContent).join("");
const dialog = () => all((el) => el.getAttribute("role") === "dialog")[0];

/** Presses a button (detail 0: with the keyboard), as the page would: the dialog around it sees it first. */
async function press(label: string, by: "keyboard" | "mouse", next: unknown) {
  const el = button(label);
  const event = { detail: by === "keyboard" ? 0 : 1, stopPropagation() {} };
  const props = (node: MiniElement) => (node as never as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(node).find((k) => k.startsWith("__reactProps"))!];
  const box = dialog();
  answer = next;
  body().focus(); // the pressed button is disabled while its move is sent
  await act(async () => {
    if (box && findAll(box as never, (n) => n === el).length) props(box).onClickCapture?.(event);
    props(el).onClick(event);
  });
  await advance(3000);
}
/** The engine asks something new, by no doing of this player. */
const ask = async (question: unknown) => { answer = question; await act(async () => { void assistController.query(); }); await advance(3000); };

describe("a question takes the focus only right after your own keyboard move", () => {
  it("the zone question of a Summon does, and so does the one after it", async () => {
    await press("#5", "keyboard", zone);
    expect(focused().getAttribute("aria-label")).toBe("Pick the zone from a list");
    await press("List", "keyboard", zone);
    await press("Monster Zone 3", "keyboard", position);
    expect(focused().tagName).toBe("button");
  });

  it("an effect question gives it to Yes, not to No or Cancel: a second Enter must not throw the effect away", async () => {
    await press("#5", "keyboard", yesNo);
    expect(focused().textContent).toBe("Yes (Space)");
  });

  it("a question with nothing but Cancel takes it itself", () => {
    act(() => root.render(<MdPromptDialog label="Q" focusFirst><p>Really?</p><button {...DECLINES}>Cancel</button></MdPromptDialog>));
    expect(focused().className).toBe("ygo-md-prompt-content");
  });

  it.each([
    ["after a question that took it", zone],
    ["after a move that asked nothing", myTurn],
  ])("a later question does not, %s, and is announced", async (_name, next) => {
    await press("#5", "keyboard", next);
    if (next === zone) { await press("List", "mouse", zone); await press("Monster Zone 3", "mouse", myTurn); }
    await ask(yesNo);
    expect(dialog()).toBeTruthy();
    expect(focused() === body()).toBe(true);
    expect(announced()).toBe("Yes or no?");
  });

  it("never from somebody who is writing", async () => {
    await press("#5", "keyboard", { available: false }); // the engine is still at it
    const chat = all((el) => el.tagName === "textarea")[0];
    chat.focus();
    await ask(zone);
    expect(focused() === chat).toBe(true);
    expect(announced()).toBe("Choose a zone on the field");
  });
});
