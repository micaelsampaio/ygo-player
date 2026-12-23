import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType, YGODuelEvents } from "ygo-core";
import { findAll, installMiniDom, type MiniElement } from "../player-hud/mini-dom.test-helper";
import { DeckDrawButton, DrawButton } from "./DrawButton";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); dom = installMiniDom(); root = createRoot(dom.container as never); });
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.useRealTimers(); });

function manualDuel(options: object = {}) {
  const pile = { mainDeck: [{}, {}] };
  const logs: object[] = [{ type: YGODuelEvents.LogType.DuelTurn, player: 0 }];
  const drawFromDeck = vi.fn();
  const duel = {
    ygo: { options, state: { turn: 3, turnPlayer: 0, phase: "Draw", fields: [pile, pile] }, duelLog: { logs } },
    client: { type: YGOClientType.PLAYER }, config: { gameMode: "DUEL" }, perspective: { playerIndex: 0 }, fields: [],
    gameActions: { drawFromDeck },
  };
  return { duel: duel as never, drawFromDeck, logs };
}
const buttons = () => findAll(dom.container as never, (el: MiniElement) => el.textContent.trim() === "Draw" && Object.keys(el).some((k) => k.startsWith("__reactProps") && (el as any)[k].onClick));
const props = () => { const b = buttons()[0] as any; return b[Object.keys(b).find((k) => k.startsWith("__reactProps"))!]; };

describe("DrawButton", () => {
  it("draws one card however often it is pressed, and goes once the draw is on the board", () => {
    const { duel, drawFromDeck, logs } = manualDuel();
    act(() => root.render(<DrawButton duel={duel} />));
    const { onClick } = props();
    act(() => { onClick({ stopPropagation() {} }); onClick({ stopPropagation() {} }); });
    act(() => props().onClick({ stopPropagation() {} }));
    expect(drawFromDeck.mock.calls).toEqual([[{ player: 0 }]]);
    logs.push({ type: YGODuelEvents.LogType.DrawCardFromDeck, player: 0 });
    act(() => root.render(<DrawButton duel={duel} />));
    expect(buttons()).toHaveLength(0);
  });

  it("steps aside for an open menu or dialog; none in an engine duel", () => {
    const { duel } = manualDuel();
    act(() => root.render(<DrawButton duel={duel} boardTaken />));
    expect(buttons()).toHaveLength(0);
    act(() => root.render(<DrawButton duel={manualDuel({ assistedMode: true }).duel} />));
    expect(buttons()).toHaveLength(0);
  });
});

describe("DeckDrawButton", () => {
  it("at the top of your own opened deck: draws and closes it; not in the opponent's", () => {
    const { duel, drawFromDeck } = manualDuel();
    const onDrawn = vi.fn();
    act(() => root.render(<DeckDrawButton duel={duel} player={0} onDrawn={onDrawn} />));
    act(() => props().onClick({}));
    expect(drawFromDeck).toHaveBeenCalledWith({ player: 0 });
    expect(onDrawn).toHaveBeenCalledTimes(1);
    act(() => root.render(<DeckDrawButton duel={duel} player={1} onDrawn={onDrawn} />));
    expect(buttons()).toHaveLength(0);
  });
});
