import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType, YGOCommands, YGOCore, YGODuelPhase } from "ygo-core";
import { EventBus } from "../../scripts/event-bus";
import type { YGODuel } from "../../core/YGODuel";
import { findAll, installMiniDom, propsOf } from "../components/player-hud/mini-dom.test-helper";
import { RedoButton, UndoButton, useUndo } from "./undo-buttons";

/** The Redo button over a real core whose undo and redo come from the server, a round trip later. */

const ROUND_TRIP_MS = 150;

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("HTMLInputElement", class {}); dom = installMiniDom(); });
afterEach(() => { act(() => root.unmount()); dom.restore(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function open({ options = { botDuel: true, hiddenInfoClient: true }, client = YGOClientType.PLAYER, gameMode = "EDITOR" }: { options?: Record<string, unknown>; client?: YGOClientType; gameMode?: string } = {}) {
  const card = (id: number) => ({ id, name: `Card ${id}`, type: "Effect Monster", frameType: "effect", desc: "", atk: 0, def: 0, level: 4 });
  const player = (name: string) => ({ name, mainDeck: Array.from({ length: 10 }, (_, i) => card(1000 + i)), extraDeck: [] });
  const core = new YGOCore({ players: [player("a"), player("b")], options: { shuffleDecks: false } } as never);
  core.start();
  const events = new EventBus<{ "render-ui": () => void }>();
  const changed = () => events.dispatch("render-ui");
  const later = (move: () => void) => () => { setTimeout(() => { move(); changed(); }, ROUND_TRIP_MS); };
  const duel = {
    ygo: new Proxy(core, { get: (target, key) => { if (key === "options") return options; const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value; } }),
    events, client: { type: client }, config: { gameMode },
    serverActions: { controls: { previousCommand: later(() => core.undo()), nextCommand: later(() => core.redo()) } },
  } as unknown as YGODuel;
  function Buttons() {
    const [, setTick] = useState(0);
    useEffect(() => { events.on("render-ui", () => setTick((n) => n + 1)); }, []);
    const state = useUndo(duel);
    return <><RedoButton state={state} /><UndoButton duel={duel} state={state} /></>;
  }
  root = createRoot(dom.container as never);
  act(() => root.render(<Buttons />));
  return {
    core,
    phase: (phase: YGODuelPhase) => act(() => { core.exec(new YGOCommands.DuelPhaseCommand({ phase })); changed(); }),
    chat: () => act(() => { core.exec(new YGOCommands.ChatCommand({ username: "a", message: "hi" } as never)); changed(); }),
    /** A move of the timeline that no button made (a key, another player, a reload). */
    elsewhere: (move: () => void) => act(() => { move(); changed(); }),
  };
}

const button = (label: string) => findAll(dom.container as never, (el) => el.getAttribute("aria-label") === label)[0];
const press = async (label: string) => {
  await act(async () => { propsOf(button(label)!).onClick({ preventDefault() {}, stopPropagation() {}, nativeEvent: {} }); });
  await act(async () => { await vi.advanceTimersByTimeAsync(ROUND_TRIP_MS); });
};

describe("the Redo button", () => {
  it("shows after the first undo, and goes once all of it is redone", async () => {
    const { phase } = open();
    phase(YGODuelPhase.Standby); phase(YGODuelPhase.Main1);
    expect(button("Redo")).toBeUndefined();
    await press("Undo");
    expect(button("Redo")).toBeDefined();
    await press("Undo");
    await press("Redo");
    expect(button("Redo")).toBeDefined();
    await press("Redo");
    expect(button("Redo")).toBeUndefined();
  });

  it("goes with a new move, which replaces what was undone", async () => {
    const { phase } = open();
    phase(YGODuelPhase.Standby);
    await press("Undo");
    phase(YGODuelPhase.Standby);
    expect(button("Redo")).toBeUndefined();
  });

  it("shows after an undo with the keyboard too", () => {
    const { core, phase, elsewhere } = open();
    phase(YGODuelPhase.Standby);
    elsewhere(() => core.undo());
    expect(button("Redo")).toBeDefined();
  });

  it("isn't there for chat after the last move: nothing of that can be redone", async () => {
    const { core, phase, chat } = open();
    phase(YGODuelPhase.Standby);
    chat();
    expect(core.hasNextCommand()).toBe(true);
    expect(button("Redo")).toBeUndefined();
    await press("Undo");
    expect(button("Redo")).toBeDefined();
  });

  it.each([
    ["two people with hidden information", { options: { hiddenInfoClient: true } }],
    ["a spectator", { client: YGOClientType.SPECTATOR }],
    ["a replay", { gameMode: "REPLAY" }],
  ])("isn't offered to %s, nor is Undo", (_name, props) => {
    const { core, phase, elsewhere } = open(props);
    phase(YGODuelPhase.Standby);
    elsewhere(() => core.undo());
    expect(button("Undo")).toBeUndefined();
    expect(button("Redo")).toBeUndefined();
  });
});
