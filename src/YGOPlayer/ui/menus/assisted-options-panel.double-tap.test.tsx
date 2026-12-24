import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, type MiniElement } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { idle, panelDuel, zone } from "./assisted-options-panel.test-helper";

/** An answer belongs to the question it was given to: a double tap must not answer the next one, which nobody has read. */

const chain = (botDuel: boolean) => ({
  available: true, pending: "chain", botDuel,
  respond: { activatable: [{ code: 7, ctrl: 0, loc: 8, seq: 0 }], canPass: true, forced: false, chainLength: 1, responding: true, chain: [{ code: 99, ctrl: 1, loc: 8, seq: 0 }] },
});
const yesNo = { available: true, pending: "prompt", botDuel: true, prompt: { player: 0, msg: 13, kind: "yesNo" } };
const battle = { available: true, pending: "battle", nextPhase: "Main Phase 2", options: { attackable: [], activatable: [] } };

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); });
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.useRealTimers(); });

const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const button = (label: string) => findAll(dom.container as never, (el) => el.tagName === "button" && el.textContent.includes(label))[0] as MiniElement | undefined;
const tap = async (label: string) => {
  const el = button(label);
  if (!el || el.hasAttribute("disabled")) return;
  const props = (el as never as Record<string, { onClick(e: unknown): void }>)[Object.keys(el).find((k) => k.startsWith("__reactProps"))!];
  await act(async () => { props.onClick({ detail: 1, stopPropagation() {} }); });
};

/** The panel with `question` on screen; the server's answers to later queries come when `reply` is called, oldest first. */
async function open(question: unknown, options: Record<string, unknown>) {
  const made = panelDuel({ answer: () => question, options });
  const waiting: ((question: unknown) => void)[] = [];
  root = createRoot(dom.container as never);
  act(() => root.render(<AssistedOptionsPanel duel={made.duel as never} />));
  await advance(3000);
  await tap("▸"); // the panel's rows are folded away at first
  await advance(500); // the question is read
  made.assist.query.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
  return { ...made, reply: async (next: unknown) => { await act(async () => { waiting.shift()!(structuredClone(next)); }); } };
}

describe("a second tap", () => {
  it.each([
    ["Don't respond, against the bot", chain(true), { botDuel: true }, "Don't respond"],
    ["Don't respond, against a person", chain(false), {}, "Don't respond"],
    ["No", yesNo, { botDuel: true }, "No"],
    ["the next phase", battle, {}, "Main Phase 2"],
  ])("sends nothing until the next question could be read: %s", async (_name, question, options, label) => {
    const { assist, assistController, reply } = await open(question, options);
    void assistController.query(); // the panel's own re-check is on its way when the first tap comes
    await tap(label);
    expect(assist.choose).toHaveBeenCalledTimes(1);

    await tap(label);
    await reply(question); // the old question once more
    await advance(1000);
    await tap(label);
    expect(assist.choose).toHaveBeenCalledTimes(1);

    await reply(question); // the next one, which looks the same
    for (let i = 0; i < 60 && (!button(label) || button(label)!.hasAttribute("disabled")); i++) await advance(16);
    await tap(label);
    expect(assist.choose).toHaveBeenCalledTimes(1);

    await advance(400);
    await tap(label);
    expect(assist.choose).toHaveBeenCalledTimes(2);
  });

  it("is not needed for a card dropped on a zone: the drop answers the zone question at once", async () => {
    const { assist, assistController, reply } = await open(idle, { botDuel: true });
    assistController.setDropIntent({ code: 5, zone: "M-3", faceDown: false, at: Date.now() });
    void assistController.query();
    await reply(zone);
    expect(assist.choose).toHaveBeenCalledWith({ commandType: "Respond Prompt", data: { player: 0, loc: 4, seq: 2 } });
  });
});
