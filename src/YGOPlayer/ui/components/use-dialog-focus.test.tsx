import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { installMiniDom } from "./player-hud/mini-dom.test-helper";
import { EventBus } from "../../scripts/event-bus";
import { DeckSearchPopup } from "../menus/deck-search/DeckSearchPopup";
import { PileChoicePopup } from "../menus/pile-choice/PileChoicePopup";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { dom = installMiniDom(); root = createRoot(dom.container as never); });
afterEach(() => { act(() => root.unmount()); dom.restore(); });

const duel = {
  events: new EventBus<Record<string, never>>(),
  serverActions: { room: { send: () => true } },
  globalHotKeysManager: { on: () => () => {} },
  perspective: { playerIndex: 0 },
  config: {},
  ygo: { options: {}, state: { getCardData: () => ({ name: "Marauding Captain", images: { small_url: "mc.jpg" } }), fields: [] } },
};
const focused = () => {
  const el = document.activeElement as unknown as { getAttribute(name: string): string | null } | null;
  return el && [el.getAttribute("role"), el.getAttribute("aria-label")];
};

describe("a window over the board takes the focus", () => {
  it("the deck search window", () => {
    act(() => root.render(<DeckSearchPopup duel={duel as never} visible />));
    expect(focused()).toEqual(["dialog", "Search your deck"]);
  });

  it("the engine's card choice from a pile, but not away from a message being written", () => {
    const popup = <PileChoicePopup duel={duel as never} container={dom.container as never} selected={[]} busy={false} pendingKey={null}
      prompt={{ kind: "card", min: 1, max: 1, player: 0, candidates: [{ code: 1, ctrl: 0, loc: 1, seq: 0 }] } as never}
      onToggle={vi.fn()} onPick={vi.fn()} onConfirm={vi.fn()} onClose={vi.fn()} />;
    act(() => root.render(popup));
    expect(focused()?.[0]).toBe("dialog");
    act(() => root.render(<></>));
    const chat = document.createElement("textarea");
    (chat as unknown as { tagName: string }).tagName = "TEXTAREA";
    chat.focus();
    act(() => root.render(popup));
    expect(document.activeElement).toBe(chat);
  });
});
