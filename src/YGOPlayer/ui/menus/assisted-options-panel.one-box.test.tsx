import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, type MiniElement } from "../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "./assisted-options-panel";
import { panelDuel } from "./assisted-options-panel.test-helper";

/** DU-06: a response window is one question in one box, with one way to say no and one wording. */

const LOC_SZONE = 0x08;
const trap = { code: 7, ctrl: 0, loc: LOC_SZONE, seq: 1 };
const response = (chain: unknown[]) => ({
  available: true, pending: "chain", botDuel: true, ygoPhase: "Main Phase 1",
  respond: { activatable: [trap], canPass: true, forced: false, chainLength: chain.length, responding: chain.length > 0, chain },
});
const onChain = { code: 9, ctrl: 1, loc: LOC_SZONE, seq: 0 };

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let sent: unknown[];
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); sent = []; });
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.useRealTimers(); });

async function open(answer: unknown, options: Record<string, unknown>) {
  const made = panelDuel({ answer: () => answer, options });
  const duel = made.duel as any;
  duel.ygo.state.turnPlayer = 1;
  duel.ygo.state.phase = "Main Phase 1";
  duel.ygo.state.chain = [{ id: 9 }];
  duel.ygo.state.getCardData = (code: number) => ({ 7: { id: 7, name: "My Trap", desc: "Destroy 1 card." }, 9: { id: 9, name: "Their Card", desc: "Draw 2 cards." } })[code];
  duel.assistController.choose = (choice: unknown) => { sent.push(choice); return new Promise(() => {}); };
  root = createRoot(dom.container as never);
  act(() => root.render(<AssistedOptionsPanel duel={duel} />));
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); }); // the question is read
}

const isShown = (el: MiniElement): boolean => {
  for (let n: any = el; n; n = n.parentNode) if (n.style?.display === "none" || n.className === "ygo-visually-hidden") return false;
  return true;
};
const all = (match: (el: MiniElement) => boolean) => findAll(dom.container as never, match).filter(isShown);
const buttons = (re: RegExp) => all((el) => el.tagName === "button" && re.test(el.textContent));
const boxes = () => all((el) => /ygo-md-prompt |ygo-turn-hint$|ygo-assisted-options-panel/.test(`${el.className} `.trimEnd()) || el.getAttribute("role") === "dialog");
const click = async (el: MiniElement) => {
  const props = (el as never as Record<string, Record<string, (e: unknown) => void>>)[Object.keys(el).find((k) => k.startsWith("__reactProps"))!];
  await act(async () => { props.onClick({ detail: 1, stopPropagation() {} }); });
};

describe("bot duel, a response window", () => {
  it.each([
    ["a card on the chain", [onChain]],
    ["an open window (nothing on the chain)", []],
  ])("%s: one box, one Don't respond, no Continue", async (_name, chain) => {
    await open(response(chain), { botDuel: true });
    expect(boxes().map((el) => el.className.split(" ")[1] ?? el.className)).toHaveLength(1);
    expect(buttons(/Don't respond/).map((el) => el.textContent)).toHaveLength(1);
    expect(all((el) => el.childNodes.length === 1 && /Continue/.test(el.textContent)).map((el) => el.textContent)).toEqual([]);
  });

  it("the first tap on the card shows its text; only Effect Activation activates it", async () => {
    await open(response([onChain]), { botDuel: true });
    const body = () => all((el) => el.className === "ygo-md-card-text-body")[0].textContent;
    expect(body()).toBe("Draw 2 cards."); // what you would answer
    const thumb = all((el) => el.tagName === "button" && /ygo-md-prompt-thumb/.test(el.className))[0];
    await click(thumb);
    expect(sent).toEqual([]);
    expect(body()).toBe("Destroy 1 card.");
    await click(thumb);
    expect(sent).toEqual([]);
    await click(buttons(/Effect Activation/)[0]);
    expect(sent).toMatchObject([{ commandType: "Activate", data: { id: 7 } }]);
  });

  it("a scale is placed, its effect isn't activated", async () => {
    await open(response([{ ...onChain, desc: "1160" }]), { botDuel: true });
    expect(all((el) => el.getAttribute("role") === "dialog")[0].getAttribute("aria-label")).toBe('"Their Card" is placed in the Pendulum Zone. Chain a card or effect?');
  });
});

describe("a duel with another player, a response window", () => {
  it("is the open panel alone: no second box with a second button", async () => {
    await open({ ...response([onChain]), botDuel: false }, {});
    expect(boxes().map((el) => el.className.split(" ")[1] ?? el.className)).toHaveLength(1);
    expect(buttons(/Don't respond/).map((el) => el.textContent)).toHaveLength(1);
  });
});
