import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EventBus } from "../../scripts/event-bus";
import { installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { ASK_AGAIN_MS, useAskAgain } from "./use-ask-again";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let responding: boolean;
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

function setup() {
  const events = new EventBus<Record<string, (...args: never[]) => void>>();
  const refresh = vi.fn();
  const duel = { events, commands: { isBusy: () => false }, assistController: { inFlight: 0, refresh } };
  const Probe = ({ waiting }: { waiting: boolean }) => { responding = useAskAgain(duel as never, waiting); return null; };
  const show = (waiting: boolean) => act(() => root.render(<Probe waiting={waiting} />));
  const opponentDeciding = (deciding: boolean) => act(() => (events.dispatch as (e: string, d: unknown) => void)("opponent-deciding", { roomId: "r", deciding }));
  return { refresh, duel, show, opponentDeciding };
}

describe("useAskAgain: a player with nothing on offer in a duel between two people", () => {
  it("asks as soon as the opponent's question closes", () => {
    const t = setup();
    t.show(true);
    t.opponentDeciding(true);
    expect(responding).toBe(true);
    expect(t.refresh).not.toHaveBeenCalled();
    t.opponentDeciding(false);
    expect(t.refresh).toHaveBeenCalledTimes(1);
    expect(responding).toBe(false);
  });

  it("asks every 5 s when the opponent's client says nothing, and stops once there is something", () => {
    const t = setup();
    t.show(true);
    expect(responding).toBe(false);
    act(() => { vi.advanceTimersByTime(ASK_AGAIN_MS); });
    expect(t.refresh).toHaveBeenCalledTimes(1);
    expect(responding).toBe(true);
    act(() => { vi.advanceTimersByTime(ASK_AGAIN_MS); });
    expect(t.refresh).toHaveBeenCalledTimes(2);
    t.show(false);
    expect(responding).toBe(false);
    act(() => { vi.advanceTimersByTime(4 * ASK_AGAIN_MS); });
    expect(t.refresh).toHaveBeenCalledTimes(2);
  });

  it("never while a question to the server is open or the board is still moving", () => {
    const t = setup();
    t.duel.assistController.inFlight = 1;
    t.show(true);
    act(() => { vi.advanceTimersByTime(ASK_AGAIN_MS); });
    t.duel.assistController.inFlight = 0;
    t.duel.commands.isBusy = () => true;
    act(() => { vi.advanceTimersByTime(ASK_AGAIN_MS); });
    expect(t.refresh).not.toHaveBeenCalled();
  });
});
