import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType } from "ygo-core";
import { EventBus } from "../../../scripts/event-bus";
import { installMiniDom } from "../player-hud/mini-dom.test-helper";
import { FirstDuelTips } from "./FirstDuelTips";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.useRealTimers(); });

describe("FirstDuelTips step aside for a choice", () => {
  const events = new EventBus<Record<string, (payload: { open: boolean }) => void>>();
  const duel = {
    ygo: { options: { botDuel: true, assistedMode: true } },
    client: { type: YGOClientType.PLAYER },
    config: { gameMode: "EDITOR" },
    events,
  };
  const render = (boardTaken: boolean) => act(() => root.render(<FirstDuelTips duel={duel as never} boardTaken={boardTaken} />));
  const text = () => (dom.container as unknown as { textContent: string }).textContent;

  it("while the engine asks something, and while a menu or a selection has the board; then they come back", () => {
    root = createRoot(dom.container as never);
    render(false);
    expect(text()).toContain("Tip 1 of 3");
    act(() => events.dispatch("local-decision", { open: true }));
    expect(text()).toBe("");
    act(() => events.dispatch("local-decision", { open: false }));
    expect(text()).toContain("Tip 1 of 3");
    render(true);
    expect(text()).toBe("");
    render(false);
    expect(text()).toContain("Tip 1 of 3");
  });

  it("and for good once a challenge is Solved or Failed", () => {
    const puzzle = { roomId: "r1", puzzleId: "p1", name: "Flash", goal: { type: "win" }, goalText: "Win this turn", status: "playing", attempt: 1 };
    const challenge = { ...duel, ygo: { options: { ...duel.ygo.options, puzzle } } };
    root = createRoot(dom.container as never);
    act(() => root.render(<FirstDuelTips duel={challenge as never} />));
    expect(text()).toContain("Tip 1 of 3");
    act(() => events.dispatch("puzzle-state", { ...puzzle, status: "solved" } as never));
    expect(text()).toBe("");
  });
});
