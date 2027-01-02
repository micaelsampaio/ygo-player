import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, propsOf, type MiniElement } from "../../components/player-hud/mini-dom.test-helper";
import { AssistedOptionsPanel } from "../assisted-options-panel";
import { panelDuel } from "../assisted-options-panel.test-helper";
import { NAMES_ANSWER_MS, NAMES_IDLE_MS, NAMES_RATE_LIMIT_MS, NAMES_RETRY_MS, NAMES_TYPING_MS } from "./use-card-names";

/** "Declare a card name", in the options panel as the player gets it: every answer the server can give. */

const question = () => ({ available: true, pending: "prompt", prompt: { player: 0, msg: 142, kind: "announceCard", code: 43711255 } });
const nothing = { available: false };
const card = (id: number, name: string) => ({ id, name, type: "Effect Monster", frameType: "effect" });
const ASH = card(14558127, "Ash Blossom & Joyous Spring");
const MAXX = card(23434538, "Maxx \"C\"");
const list = (names: unknown[], more = false) => ({ available: true, names, more });

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let answer: unknown;
let names: ReturnType<typeof vi.fn>;
let made: ReturnType<typeof panelDuel>;
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

/** The question's answer comes, is drawn, and has been up long enough to be read (then its names are here too). */
const settle = async () => { await advance(1500); await advance(1500); };

async function open(options: Record<string, unknown> = {}) {
  made = panelDuel({ answer: () => answer, options });
  Object.assign(made.assist, { names });
  Object.assign(made.duel, { createCdnUrl: (p: string) => p, cardBackUrl: () => "/back.png" });
  Object.assign(made.duel.ygo.state, { getCardData: (code: number) => (code === 43711255 ? { id: code, name: "Prohibition", images: { small_url: "/43711255.jpg" } } : undefined) });
  Object.assign(made.duel.serverActions, { controls: { previousCommand: vi.fn() } });
  act(() => root.render(<><textarea /><AssistedOptionsPanel duel={made.duel as never} /></>));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  dom = installMiniDom();
  root = createRoot(dom.container as never);
  answer = question();
  names = vi.fn(async () => list([ASH, MAXX]));
});
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.useRealTimers(); });

const all = (match: (el: MiniElement) => boolean) => findAll(dom.container as never, match);
const dialog = () => all((el) => el.getAttribute("role") === "dialog")[0];
const shown = () => !!dialog() && dialog().style.display !== "none";
const field = () => all((el) => el.tagName === "input")[0];
const cards = () => all((el) => el.className.split(" ").includes("ygo-md-name-card"));
const status = () => all((el) => el.className === "ygo-md-name-status")[0].textContent;
const alert = () => all((el) => el.className === "ygo-md-name-error")[0]?.textContent;
const button = (label: string) => all((el) => el.tagName === "button" && el.textContent.includes(label))[0];
const confirm = () => button("Confirm");
const focused = () => document.activeElement as unknown as MiniElement;
const type = async (value: string, wait = NAMES_TYPING_MS) => { act(() => propsOf(field()).onChange({ target: { value } })); await advance(wait); };
const click = async (el: MiniElement, detail = 1) => { await act(async () => { propsOf(el).onClick({ detail, stopPropagation() {} }); }); };
const key = (el: MiniElement, k: string, more = {}) => act(() => { propsOf(el).onKeyDown({ key: k, repeat: false, nativeEvent: {}, preventDefault() {}, stopPropagation() {}, ...more }); });

describe("the card name window", () => {
  it("says in every query that this player has it, and not when the page can't ask for names", async () => {
    await open();
    expect(made.assist.query).toHaveBeenCalledWith({ shows: ["announceCard"] });
    delete (made.assist as { names?: unknown }).names;
    await act(async () => { void made.assistController.query(); });
    expect(made.assist.query).toHaveBeenLastCalledWith(undefined);
  });

  it.each<Record<string, unknown>>([{}, { botDuel: true }])("asks with the card, and offers your own and the open cards before you type (%o)", async (options) => {
    await open(options);
    expect(shown()).toBe(true);
    expect(dialog().getAttribute("aria-label")).toBe("Declare a card name");
    expect(dialog().textContent).toContain("Prohibition");
    expect(names.mock.calls).toEqual([[""]]);
    expect(cards().map((c) => c.textContent)).toEqual([ASH.name, MAXX.name]);
    expect(status()).toBe("Your cards and the open cards. Type to search all cards.");
    expect(focused()).toBe(field());
  });

  it("tells the sign for the other player that the question is a card name, and no other question does", async () => {
    await open();
    const told: unknown[] = [];
    (made.events as unknown as { on(e: string, f: (p: unknown) => void): void }).on("relay-decision", (p) => told.push(p));
    answer = { available: true, pending: "prompt", prompt: { kind: "yesNo", player: 0, desc: "0" } };
    await click(cards()[1]);
    await click(confirm());
    await settle();
    expect(told.at(-1)).toEqual({ open: true });
    answer = question();
    await click(button("Yes"));
    await settle();
    expect(told.at(-1)).toEqual({ open: true, cardName: true });
  });

  it("one tap selects, only Confirm sends", async () => {
    await open();
    expect(confirm().hasAttribute("disabled")).toBe(true);
    await click(cards()[1]);
    expect(cards()[1].getAttribute("aria-pressed")).toBe("true");
    expect(made.assist.choose).not.toHaveBeenCalled();
    answer = nothing;
    await click(confirm());
    expect(made.assist.choose).toHaveBeenCalledWith({ commandType: "Respond Prompt", data: { code: MAXX.id } });
    await settle();
    expect(dialog()).toBeUndefined();
  });

  it("with the keyboard: Enter takes the best match, a second one sends it, a held one does not", async () => {
    await open();
    await type("ash");
    key(field(), "Enter");
    expect(focused()).toBe(confirm());
    const preventDefault = vi.fn();
    key(confirm(), "Enter", { repeat: true, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    key(field(), "ArrowDown");
    expect(focused()).toBe(cards()[0]);
    key(cards()[0], "ArrowRight");
    expect(focused()).toBe(cards()[1]);
    key(cards()[1], "ArrowUp");
    expect(focused()).toBe(field());
  });

  it("Enter does nothing while the cards are those of an older text", async () => {
    await open();
    await type("ash", 0);
    key(field(), "Enter");
    expect(confirm().hasAttribute("disabled")).toBe(true);
  });

  it("never takes the focus from somebody who is writing", async () => {
    answer = nothing;
    await open();
    const chat = all((el) => el.tagName === "textarea")[0];
    chat.focus();
    answer = question();
    await act(async () => { void made.assistController.query(); });
    await settle();
    expect(shown()).toBe(true);
    expect(focused()).toBe(chat);
  });

  it("a bot duel's own turn can cancel the play; two people can't", async () => {
    await open({ botDuel: true });
    await click(button("Cancel"));
    expect((made.duel.serverActions as unknown as { controls: { previousCommand: unknown } }).controls.previousCommand).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    root = createRoot(dom.container as never);
    await open();
    expect(button("Cancel")).toBeUndefined();
  });

  it("can be made small to see the field, with the search kept", async () => {
    await open();
    await type("ash");
    const peek = all((el) => el.className === "ygo-md-prompt-peek")[0];
    await click(peek);
    expect(dialog().className).toContain("is-peeking");
    await click(peek);
    expect(propsOf(field()).value).toBe("ash");
  });
});

describe("the server's answers", () => {
  it("waits until the typing stops, and asks for the trimmed text", async () => {
    await open();
    await type("a", 100);
    await type("as", 100);
    await type(" ash ", NAMES_TYPING_MS - 1);
    expect(names).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(names.mock.calls).toEqual([[""], ["ash"]]);
  });

  it("a late answer to an older text does not replace a newer one", async () => {
    await open();
    let late: (value: unknown) => void = () => undefined;
    names.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    await type("ma");
    names.mockImplementationOnce(async () => list([ASH]));
    await type("ash");
    await act(async () => { late(list([MAXX])); });
    expect(cards()).toHaveLength(2); // still the first list
    await advance(1);
    expect(cards().map((c) => c.textContent)).toEqual([ASH.name]);
  });

  it("one request at a time: the newest text waits for the running one, the texts between are never asked", async () => {
    await open();
    let late: (value: unknown) => void = () => undefined;
    names.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    await type("m");
    await type("ma");
    await type("maxx");
    expect(names.mock.calls).toEqual([[""], ["m"]]);
    await act(async () => { late(list([MAXX])); });
    await advance(1);
    expect(names.mock.calls).toEqual([[""], ["m"], ["maxx"]]);
  });

  it("a request that is never answered does not hold up the next text for good", async () => {
    await open();
    names.mockImplementationOnce(() => new Promise(() => undefined));
    await type("ma");
    await type("maxx");
    names.mockImplementation(async () => list([MAXX]));
    await advance(NAMES_ANSWER_MS);
    expect(names).toHaveBeenLastCalledWith("maxx");
    expect(cards()).toHaveLength(1);
  });

  it("every answer slower than the limit: the late one is taken, and nothing is asked again after it", async () => {
    await open();
    names.mockImplementation(() => new Promise((resolve) => { setTimeout(() => resolve(list([MAXX])), NAMES_ANSWER_MS + 2500); }));
    await type("maxx");
    await advance(NAMES_ANSWER_MS);
    expect(status()).toBe("The card names didn't load. Trying again…");
    await advance(2500);
    expect(status()).toBe("1 card");
    const asked = names.mock.calls.length;
    await advance(4 * NAMES_ANSWER_MS);
    expect(status()).toBe("1 card"); // the second request ran out of time too: the names stay
    expect(names).toHaveBeenCalledTimes(asked);
  });

  it("a late answer counts only for the text typed now, and never over a newer answer", async () => {
    await open();
    const late: ((value: unknown) => void)[] = [];
    names.mockImplementation(() => new Promise((resolve) => { late.push(resolve); }));
    await type("maxx");
    await advance(NAMES_ANSWER_MS + NAMES_RETRY_MS); // the second request for it is out
    await type("ash");
    await act(async () => { late[0](list([MAXX])); });
    expect(cards()).toHaveLength(2); // typed on: still the first list
    await advance(NAMES_ANSWER_MS);
    await act(async () => { late[2](list([ASH])); });
    expect(cards().map((c) => c.textContent)).toEqual([ASH.name]);
    await type("maxx");
    await act(async () => { late[3](list([MAXX])); });
    await act(async () => { late[1](list([ASH, MAXX])); });
    expect(cards().map((c) => c.textContent)).toEqual([MAXX.name]);
  });

  it("one that ran into the rate limit makes the waiting text wait that second too", async () => {
    await open();
    let late: (value: unknown) => void = () => undefined;
    names.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    await type("ma");
    await type("maxx");
    await act(async () => { late({ available: false, error: "rate limit" }); });
    await advance(NAMES_RATE_LIMIT_MS - 1);
    expect(names).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(names).toHaveBeenLastCalledWith("maxx");
  });

  it("a new list without the selected card drops it, one with it keeps it", async () => {
    await open();
    await click(cards()[0]);
    names.mockImplementation(async () => list([ASH]));
    await type("ash");
    expect(confirm().hasAttribute("disabled")).toBe(false);
    names.mockImplementation(async () => list([MAXX]));
    await type("maxx");
    expect(confirm().hasAttribute("disabled")).toBe(true);
  });

  it("nothing fits, and more fit than are listed", async () => {
    names.mockImplementation(async () => list([]));
    await open();
    expect(status()).toBe("Type a card name to search.");
    await type("zzz");
    expect(status()).toBe("No cards match.");
    names.mockImplementation(async () => list([ASH, MAXX], true));
    await type("a");
    expect(status()).toBe("The first 2 cards. Type more of the name to see others.");
  });

  it("rate limit (the page's socket rejects with it): the cards stay, asked again after a second", async () => {
    await open();
    names.mockImplementationOnce(async () => { throw { available: false, error: "rate limit" }; });
    await type("maxx");
    expect(cards()).toHaveLength(2);
    expect(status()).toBe("Searching…");
    names.mockImplementation(async () => list([MAXX]));
    await advance(NAMES_RATE_LIMIT_MS - 1);
    expect(names).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(names).toHaveBeenLastCalledWith("maxx");
    expect(cards()).toHaveLength(1);
  });

  it("typing on after a rate limit still waits that second", async () => {
    await open();
    names.mockImplementationOnce(async () => ({ available: false, error: "rate limit" }));
    await type("ma");
    await type("maxx");
    expect(names).toHaveBeenCalledTimes(2);
    await advance(NAMES_RATE_LIMIT_MS);
    expect(names).toHaveBeenCalledTimes(3);
  });

  it("the question is gone: the window closes and the engine is asked again", async () => {
    await open();
    const queries = made.assist.query.mock.calls.length;
    answer = nothing;
    names.mockImplementation(async () => ({ available: false }));
    await type("ash");
    await settle();
    expect(dialog()).toBeUndefined();
    expect(made.assist.query.mock.calls.length).toBeGreaterThan(queries);
  });

  it("\"gone\" while the engine still asks it: the window stays, says so, and tries again every 2 s", async () => {
    await open();
    names.mockImplementation(async () => ({ available: false }));
    const first = names.mock.calls.length;
    await type("maxx");
    const input = field();
    for (let i = 2; i <= 4; i++) {
      await advance(NAMES_RETRY_MS);
      expect(shown()).toBe(true);
      expect(field()).toBe(input); // the same window, not one opened again
      expect(status()).toBe("The card names didn't load. Trying again…");
      expect(names).toHaveBeenCalledTimes(first + i);
    }
    expect(propsOf(field()).value).toBe("maxx");
    names.mockImplementation(async () => list([MAXX]));
    await advance(NAMES_RETRY_MS);
    expect(status()).toBe("1 card");
    expect(propsOf(field()).value).toBe("maxx");
  });

  it("nothing done for 30 s: asks whether the question is still there; the window stays as it is, or closes", async () => {
    await open();
    await click(cards()[1]);
    const input = field();
    const told = vi.fn();
    (made.events as unknown as { on(e: string, f: (p: unknown) => void): void }).on("relay-decision", told);
    const queries = made.assist.query.mock.calls.length;
    await advance(NAMES_IDLE_MS - 1);
    expect(made.assist.query).toHaveBeenCalledTimes(queries);
    await advance(1);
    await settle();
    expect(made.assist.query).toHaveBeenCalledTimes(queries + 1);
    expect(shown()).toBe(true);
    expect(field()).toBe(input);
    expect(cards()[1].getAttribute("aria-pressed")).toBe("true");
    expect(told).not.toHaveBeenCalled(); // no flicker of the sign on the other page
    answer = nothing;
    await advance(NAMES_IDLE_MS);
    await settle();
    expect(dialog()).toBeUndefined();
  });

  it("an error from an earlier move is not shown in the window", async () => {
    answer = { available: true, pending: "prompt", prompt: { kind: "yesNo", player: 0, desc: "0" } };
    await open({ botDuel: false });
    made.assist.choose.mockImplementationOnce(async () => { answer = question(); throw { success: false, error: "stale options" }; });
    await click(button("Yes"));
    await settle();
    expect(shown()).toBe(true);
    expect(cards()).toHaveLength(2);
    expect(alert()).toBeUndefined();
  });

  it("a lost connection: says so, keeps the cards and the text, and asks again until it is back", async () => {
    await open();
    names.mockImplementation(async () => { throw new Error("No connection to the game server."); });
    await type("maxx");
    expect(status()).toBe("The card names didn't load. Trying again…");
    expect(cards()).toHaveLength(2);
    await advance(NAMES_RETRY_MS);
    expect(shown()).toBe(true);
    names.mockImplementation(async () => list([MAXX]));
    await advance(NAMES_RETRY_MS);
    expect(cards()).toHaveLength(1);
    expect(propsOf(field()).value).toBe("maxx");
  });

  it("name not allowed: the window comes back as it was, says why, and another card can be sent", async () => {
    await open();
    await type("ash");
    await click(cards()[0]);
    let refuse: (error: unknown) => void = () => undefined;
    made.assist.choose.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    await click(confirm());
    expect(shown()).toBe(false); // the board shows while the name is sent
    await act(async () => { refuse({ success: false, error: "name not allowed" }); });
    await settle();
    expect(shown()).toBe(true);
    expect(alert()).toBe("That name can't be declared here. Choose another card.");
    // Said in the window only: the panel behind it stays away.
    expect(all((el) => el.className.includes("ygo-assisted-options-panel"))[0].style.display).toBe("none");
    expect(propsOf(field()).value).toBe("ash");
    await click(cards()[1]);
    await click(confirm());
    expect(made.assist.choose).toHaveBeenLastCalledWith({ commandType: "Respond Prompt", data: { code: MAXX.id } });
  });

  it("stale options: asks again, and the window goes with the question", async () => {
    await open();
    await click(cards()[0]);
    made.assist.choose.mockImplementationOnce(async () => { throw { success: false, error: "stale options" }; });
    answer = nothing;
    await click(confirm());
    await settle();
    expect(dialog()).toBeUndefined();
  });

  it("the same question twice in a row starts afresh", async () => {
    await open();
    await type("ash");
    await click(cards()[0]);
    answer = question();
    await click(confirm());
    await settle();
    expect(shown()).toBe(true);
    expect(propsOf(field()).value).toBe("");
    expect(confirm().hasAttribute("disabled")).toBe(true);
  });
});

it("on a screen with hardly any height the whole window scrolls, so Confirm can be reached (CSS contract)", () => {
  const css = readFileSync(join(__dirname, "style.css"), "utf8");
  const low = css.slice(css.indexOf("@media (max-height: 320px)"));
  expect(low).toMatch(/^@media[^}]*ygo-md-prompt-content \{\s*overflow-y: auto;/);
  expect(low).toMatch(/ygo-md-prompt-view \{\s*flex: none;/);
  expect(low).toMatch(/ygo-md-name-cards \{\s*flex: none;\s*height: \d+px;/);
});

it("…with Cancel and Confirm staying at its bottom (CSS contract)", () => {
  const css = readFileSync(join(__dirname, "style.css"), "utf8");
  const low = css.slice(css.indexOf("@media (max-height: 320px)"));
  expect(low).toMatch(/ygo-md-prompt-footer \{\s*position: sticky;\s*bottom: 0;/);
});
