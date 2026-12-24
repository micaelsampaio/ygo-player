/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType } from "ygo-core";
import { EventBus } from "../../../scripts/event-bus";
import { findAll, installMiniDom, type MiniElement } from "../../components/player-hud/mini-dom.test-helper";
import { LeftMenuPanel } from "./LeftMenuPanel";
import { unreadMessages } from "./components/chat";
import { CHAT_PREVIEW_MS } from "./components/mobile-chat-button";

vi.mock("./components/selected-card-menu", () => ({ SelectedCardMenu: () => null }));

function fakeDuel({ client = YGOClientType.PLAYER, options = {} as Record<string, unknown> } = {}) {
  return {
    client: { type: client, username: "Ana" }, config: { gameMode: "DUEL" }, continuousAccept: false,
    events: new EventBus<any>(), clearActions: vi.fn(),
    serverActions: { chat: { send: vi.fn() }, ygo: {} },
    ygo: { options, events: new EventBus<any>(), commands: { index: -1, at: () => undefined } },
  };
}

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  dom = installMiniDom();
  vi.stubGlobal("HTMLInputElement", class {});
  (Object.getPrototypeOf(dom.container) as any).scrollIntoView = () => {};
});
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function show(duel: ReturnType<typeof fakeDuel>, isMobileLayout = true) {
  root = createRoot(dom.container as never);
  act(() => root.render(<LeftMenuPanel duel={duel as never} isMobileLayout={isMobileLayout} showMenus={false} />));
}
const all = (match: (el: MiniElement) => boolean) => findAll(dom.container as never, match);
const labels = () => all((el) => el.tagName === "button").map((el) => el.getAttribute("aria-label"));
const chatButton = () => all((el) => /^Chat/.test(el.getAttribute("aria-label") ?? "") && el.tagName === "button")[0];
const sheet = () => all((el) => el.className.includes("ygo-chat-sheet") && el.getAttribute("role") === "dialog")[0];
const isOpen = () => !sheet().className.includes("ygo-chat-sheet-closed");
const panel = () => all((el) => el.className.startsWith("ygo-left-menu-panel "))[0];
/** React keeps an element's props on it: the mini DOM has no events of its own. */
const press = (el: MiniElement) => act(() => {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps"))!;
  (el as any)[key].onClick({ stopPropagation() {}, preventDefault() {}, nativeEvent: {} });
});
const says = (duel: ReturnType<typeof fakeDuel>, username: string, message: string) => act(() => duel.ygo.events.dispatch("chat-message", { username, message }));

describe("the duel chat on a phone (DU-15)", () => {
  it("has a button that counts new messages and shows the newest one for a moment", () => {
    const duel = fakeDuel();
    show(duel);
    expect(chatButton().getAttribute("aria-label")).toBe("Chat");
    says(duel, "Rui", "Nice card");
    act(() => duel.events.dispatch("system-chat-message", { message: "Not allowed: that zone is taken" }));
    expect(chatButton().getAttribute("aria-label")).toBe("Chat, 2 new messages");
    const preview = () => all((el) => el.className === "ygo-chat-preview").map((el) => el.textContent);
    expect(preview()).toEqual(["Not allowed: that zone is taken"]);
    act(() => { vi.advanceTimersByTime(CHAT_PREVIEW_MS + 10); });
    expect(preview()).toEqual([]);
    expect(chatButton().getAttribute("aria-label")).toBe("Chat, 2 new messages");
  });

  it("opens the chat with everything said so far, and then nothing is new", () => {
    const duel = fakeDuel();
    show(duel);
    says(duel, "Rui", "Nice card");
    expect(isOpen()).toBe(false);
    press(chatButton());
    expect(isOpen()).toBe(true);
    expect(sheet().textContent).toContain("Nice card");
    expect(chatButton().getAttribute("aria-label")).toBe("Chat");
    says(duel, "Rui", "Your turn");
    expect(chatButton().getAttribute("aria-label")).toBe("Chat");
  });

  it("your own words are never new", () => {
    const duel = fakeDuel();
    show(duel);
    says(duel, "Ana", "Good luck");
    expect(chatButton().getAttribute("aria-label")).toBe("Chat");
    expect(unreadMessages([{ key: "1", username: "Ana", owner: true, text: "x" }, { key: "2", username: "Rui", owner: false, text: "y" }], 0)).toEqual({ count: 1, last: { key: "2", from: "Rui", text: "y" } });
  });

  it("makes way for a question of the duel, and lies under it when opened again", () => {
    const duel = fakeDuel();
    show(duel);
    press(chatButton());
    expect(panel().className).toContain("ygo-left-menu-chat-open");
    act(() => duel.events.dispatch("local-decision", { open: true }));
    expect(isOpen()).toBe(false);
    press(chatButton());
    expect(isOpen()).toBe(true);
    expect(panel().className).toContain("ygo-left-menu-chat-under-prompt");
    act(() => duel.events.dispatch("local-decision", { open: false }));
    expect(panel().className).toContain("ygo-left-menu-chat-open");
  });

  it("Thinking and Wait are in the chat; a duel without chat has no button", () => {
    show(fakeDuel());
    expect(labels()).toContain("Thinking");
    expect(labels()).toContain("Wait");
    act(() => root.unmount());
    show(fakeDuel({ options: { showChat: false } }));
    expect(chatButton()).toBeUndefined();
  });
});

describe("the side panel for somebody who watches (DU-17)", () => {
  for (const mobile of [true, false]) {
    it(`no Pass, Thinking or Wait, and no "say hi to your opponent" (${mobile ? "phone" : "desktop"})`, () => {
      show(fakeDuel({ client: YGOClientType.SPECTATOR }), mobile);
      expect(labels().filter((l) => /Pass|Thinking|Wait/.test(l ?? ""))).toEqual([]);
      expect(dom.container.textContent).toContain("No messages yet.");
      expect(dom.container.textContent).not.toContain("opponent");
    });
  }

  it("they write only in a duel whose hands are open", () => {
    const fields = (hiddenInfo?: boolean) => {
      show(fakeDuel({ client: YGOClientType.SPECTATOR, options: { hiddenInfo } }), false);
      const found = all((el) => el.tagName === "textarea").length;
      act(() => root.unmount());
      return found;
    };
    expect([fields(false), fields(true), fields()]).toEqual([1, 0, 0]);
  });

  it("a player keeps them", () => {
    show(fakeDuel(), false);
    expect(labels().filter((l) => /Pass|Thinking|Wait/.test(l ?? ""))).toHaveLength(3);
    expect(dom.container.textContent).toContain("Say hi to your opponent");
  });
});

describe("the phone chat over the board", () => {
  it("keeps its presses to itself: a tap opened the menu of the card under it, and Send did not send", () => {
    const duel = fakeDuel();
    show(duel);
    press(chatButton());
    const holds = (el: MiniElement | null, name: string) => {
      const event = { stopPropagation: vi.fn(), preventDefault: vi.fn() };
      for (let at = el as any; at; at = at.parentNode) {
        const key = Object.keys(at).find((k) => k.startsWith("__reactProps"));
        if (at !== el && key) at[key][name]?.(event);
        if (event.stopPropagation.mock.calls.length) break;
      }
      return { stopped: event.stopPropagation.mock.calls.length > 0, prevented: event.preventDefault.mock.calls.length > 0 };
    };
    const field = all((el) => el.tagName === "textarea")[0];
    const send = all((el) => el.tagName === "button" && el.getAttribute("type") === "submit")[0];
    for (const el of [field, send, chatButton()]) {
      for (const name of ["onClick", "onMouseDown", "onMouseUp", "onMouseMove"]) expect(holds(el, name)).toEqual({ stopped: true, prevented: false });
    }
  });
});
