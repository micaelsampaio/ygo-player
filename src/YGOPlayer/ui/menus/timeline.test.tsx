import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOCommandScope, type Command } from "ygo-core";
import { EventBus } from "../../scripts/event-bus";
import type { YGODuelUIEvents } from "../../core/YGODuelUIEvents";
import type { YGODuel } from "../../core/YGODuel";
import { findAll, installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { TimeLine } from "./timeline";
import { currentStep, isLiveDuel, stepText, subscribeTimeline, timelineProgress, timelineSnapshot, timelineSteps, turnStep } from "./timeline/timeline-state";

const command = (commandId: number, type = "Move Card"): Command =>
  ({ commandId, type, scope: YGOCommandScope.GAME, data: {} }) as unknown as Command;

function fakeDuel(count: number, index: number, options: Record<string, unknown> = {}, gameMode: "EDITOR" | "REPLAY" = "EDITOR") {
  const list = Array.from({ length: count }, (_, i) => command(i + 1));
  const commands = {
    index,
    get length() { return list.length; },
    at: (i: number) => list[i],
    map: <T,>(fn: (c: Command, i: number, a: Command[]) => T) => list.map(fn),
  };
  const getCardData = vi.fn(() => null);
  const duel = {
    events: new EventBus<YGODuelUIEvents>(),
    config: { gameMode },
    ygo: { commands, state: { getCardData }, options, duelLog: { logs: [] } },
    serverActions: { controls: { goToCommand: vi.fn() } },
  };
  return { duel: duel as unknown as YGODuel, list, commands, getCardData };
}

describe("timeline steps", () => {
  const list = [command(1, "Turn Order"), command(2, "Duel Turn"), command(3, "Duel Phase"), command(4, "Normal Summon"), { ...command(5, "Chat"), scope: YGOCommandScope.SYSTEM } as unknown as Command, command(6, "Duel Turn"), command(7, "Draw From Deck")];
  const steps = timelineSteps({ map: (fn) => list.map(fn) });

  it("are the game commands with their turn; the current one is the last played", () => {
    expect(steps.map((s) => [s.index, s.turn])).toEqual([[0, 0], [1, 1], [2, 1], [3, 1], [5, 2], [6, 2]]);
    expect(currentStep(steps, 4)).toBe(3);
    expect(currentStep(steps, -1)).toBe(0);
  });

  it("a turn ahead or back stops at the start of a turn", () => {
    expect(turnStep(steps, 0, 1)).toBe(1);
    expect(turnStep(steps, 2, 1)).toBe(4);
    expect(turnStep(steps, 4, 1)).toBe(5);
    expect(turnStep(steps, 5, -1)).toBe(4);
    expect(turnStep(steps, 4, -1)).toBe(1);
    expect(turnStep(steps, 1, -1)).toBe(0);
  });

  it("say what they are, and name a card only where both hands show", () => {
    const step = { index: 3, turn: 2, command: { ...command(4, "Normal Summon"), data: { id: 7 } } as unknown as Command };
    const duel = (viewOpponentCards: boolean) => ({ ygo: { options: { viewOpponentCards }, state: { getCardData: () => ({ name: "Igknight Squire" }) } } }) as unknown as YGODuel;
    expect(stepText(duel(true), step)).toBe("Turn 2: Normal Summon Igknight Squire");
    expect(stepText(duel(false), step)).toBe("Turn 2: Normal Summon");
    expect(stepText(duel(true), { ...step, command: { ...command(3, "Duel Phase"), data: { phase: "Main Phase 1" } } as unknown as Command })).toBe("Turn 2: Main Phase 1");
    expect(stepText(duel(true), { ...step, command: command(3, "Duel Turn") })).toBe("Turn 2");
  });
});

describe("a face-down card in the slider's text", () => {
  const text = (position: string, showCards: boolean) => stepText(
    { fields: [{ settings: { showCards: true } }, { settings: { showCards } }], ygo: { options: { viewOpponentCards: true }, state: { getCardData: () => ({ id: 7, name: "Mirror Force", originalOwner: 1 }) } } } as unknown as YGODuel,
    { index: 1, turn: 2, command: { ...command(2, "Set"), data: { id: 7, player: 1, zone: "S2-3", position } } as unknown as Command },
  );
  it("is named only to who may read it there", () => {
    expect(text("facedown", false)).toBe("Turn 2: Set");
    expect(text("facedown", true)).toBe("Turn 2: Set Mirror Force");
    expect(text("faceup-attack", false)).toBe("Turn 2: Set Mirror Force");
  });
});

describe("timeline subscription", () => {
  it("snapshot changes only with the current index or the command list", () => {
    const { duel, commands, list } = fakeDuel(4, 1);
    const first = timelineSnapshot(duel);
    expect(timelineSnapshot(duel)).toBe(first);
    commands.index = 2;
    const moved = timelineSnapshot(duel);
    expect(moved).not.toBe(first);
    list.push(command(5));
    expect(timelineSnapshot(duel)).not.toBe(moved);
    list[list.length - 1] = command(6); // undo + a new command: same count
    expect(timelineSnapshot(duel)).not.toBe(moved);
  });

  it("listens to render-ui and unsubscribes cleanly", () => {
    const { duel } = fakeDuel(1, 0);
    const onChange = vi.fn();
    const off = subscribeTimeline(duel, onChange);
    duel.events.dispatch("render-ui");
    duel.events.dispatch("logs-updated", []);
    expect(onChange).toHaveBeenCalledTimes(2);
    off();
    duel.events.dispatch("render-ui");
    duel.events.dispatch("commands-process-completed");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("is one named slider at the current command, not a button per command", () => {
    const { duel } = fakeDuel(133, 1);
    const html = renderToStaticMarkup(<TimeLine duel={duel} />);
    expect(html.match(/<(button|input)/g)).toEqual(["<input"]);
    expect(html).toContain('type="range" min="0" max="132" step="1"');
    expect(html).toContain('aria-label="Duel timeline" aria-valuetext="Step 2 of 133. Move Card"');
    expect(html).toContain('value="1"');
  });
});

describe("timeline in live duels", () => {
  const LIVE: Record<string, Record<string, unknown>> = {
    bot: { botDuel: true, roomId: "r" },
    assisted: { assistedMode: true, roomId: "r" },
    "assisted bot": { botDuel: true, assistedMode: true, roomId: "r" },
    pvp: { hiddenInfo: true, roomId: "r" },
    "pvp viewer": { hiddenInfoClient: true, roomId: "r" },
  };

  for (const [name, options] of Object.entries(LIVE)) {
    it(`${name}: a neutral line with no slider and no click handler`, () => {
      const { duel } = fakeDuel(5, 4, options);
      expect(isLiveDuel(duel)).toBe(true);
      const html = renderToStaticMarkup(<TimeLine duel={duel} />);
      expect(html).toContain('class="timeline timeline-live"');
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain("<button");
      expect(html).not.toContain("<input");
      expect(html).toContain("width:100.00%");
    });
  }

  it("a live line takes no pointer events (no click, no hover jump)", () => {
    const css = readFileSync(resolve(__dirname, "../../style/timeline.css"), "utf8");
    const rule = css.slice(css.indexOf(".timeline.timeline-live,"));
    expect(rule.slice(0, rule.indexOf("}"))).toMatch(/pointer-events:\s*none/);
    expect(rule.slice(0, rule.indexOf("}"))).not.toMatch(/red/);
  });

  it("the line shows how far the current command is (after an undo)", () => {
    const { commands } = fakeDuel(4, 1, LIVE.bot);
    expect(timelineProgress(commands)).toBe(0.5);
  });

  it("replays keep the slider, bot rooms included", () => {
    const { duel } = fakeDuel(3, 1, LIVE["assisted bot"], "REPLAY");
    expect(isLiveDuel(duel)).toBe(false);
    const html = renderToStaticMarkup(<TimeLine duel={duel} />);
    expect(html).not.toContain("timeline-live");
    expect(html).toContain('type="range"');
    expect(html).toContain('aria-label="Replay timeline"');
  });

  it("solo and collaborative (combo) rooms keep the slider", () => {
    for (const options of [{ solo: true, roomId: "r" }, { roomId: "r" }, {}]) {
      const { duel } = fakeDuel(2, 0, options);
      expect(isLiveDuel(duel)).toBe(false);
      expect(renderToStaticMarkup(<TimeLine duel={duel} />)).toContain('type="range"');
    }
  });
});

describe("the replay's slider", () => {
  const css = readFileSync(resolve(__dirname, "../../style/timeline.css"), "utf8");

  it("shows on a phone, 44px high, slim mode too", () => {
    expect(css).toMatch(/pointer: coarse\)[^@]*\.timeline \{\s*height: 44px/);
    expect(css).toMatch(/\.timeline\.timeline-replay \{\s*display: block/);
    expect(css).toContain(".ygo-slim .timeline:not(.timeline-replay)");
  });
});

describe("Page Up and Page Down on the slider", () => {
  it.each([["PageUp", 5], ["PageDown", 2]])("%s goes to the start of the turn on that side", (key, commandId) => {
    vi.useFakeTimers();
    const dom = installMiniDom();
    const root = createRoot(dom.container as never);
    try {
      const { duel, list } = fakeDuel(6, 3, {}, "REPLAY");
      for (const at of [1, 4]) list[at] = command(at + 1, "Duel Turn");
      act(() => root.render(<TimeLine duel={duel} />));
      const input = findAll(dom.container as never, (el) => el.tagName === "input")[0] as unknown as Record<string, { onKeyDown: (e: unknown) => void }>;
      const props = input[Object.keys(input).find((k) => k.startsWith("__reactProps"))!];
      act(() => props.onKeyDown({ key, stopPropagation: () => {}, preventDefault: () => {} }));
      act(() => { vi.advanceTimersByTime(500); });
      expect(duel.serverActions.controls.goToCommand).toHaveBeenCalledTimes(1);
      expect(duel.serverActions.controls.goToCommand).toHaveBeenCalledWith(expect.objectContaining({ commandId }));
    } finally {
      act(() => root.unmount());
      dom.restore();
      vi.useRealTimers();
    }
  });
});
