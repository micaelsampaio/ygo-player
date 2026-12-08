/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
import { describe, expect, it, vi } from "vitest";
import { countdownInteractionIgnored, isThinkingPauseTarget, THINKING_PAUSE_ATTR } from "./detail-thinking";
import { countdownStep, startCountdown, type CountdownState } from "./menus/prompt-dialog/auto-pass-countdown";
import { openActivatedCardDetail } from "./open-card-detail";
import { YGODuel } from "../core/YGODuel";
import { YGOClientType } from "ygo-core";

/** Item 59 part 2: the thinking pause while an activation's card detail is open (client only). */
const el = (inside: boolean) => ({ closest: (sel: string) => (inside && sel === `[${THINKING_PAUSE_ATTR}]` ? {} : null) }) as unknown as EventTarget;

describe("which touches stop the chain window's countdown", () => {
  it("the banner / log row that opens the detail, and anything while it's open: ignored (paused, not stopped)", () => {
    expect(isThinkingPauseTarget(el(true))).toBe(true);
    expect(countdownInteractionIgnored(false, el(true))).toBe(true);
    expect(countdownInteractionIgnored(true, el(false))).toBe(true);
  });
  it("any other touch, with the detail closed, stops it as before", () => {
    expect(countdownInteractionIgnored(false, el(false))).toBe(false);
    expect(countdownInteractionIgnored(false, null)).toBe(false);
  });
});

describe("the countdown while the detail is open: paused, then resumed where it was", () => {
  const tick = (s: CountdownState, paused: boolean) => countdownStep(s, { type: "tick", paused });
  it("10 s: 3 ticks, 5 s reading (no ticks count, touches ignored), close: it goes on from 7, fires 7 s later", () => {
    let s = startCountdown(10);
    for (let i = 0; i < 3; i++) s = tick(s, false);
    expect(s.remaining).toBe(7);
    for (let i = 0; i < 5; i++) {
      s = tick(s, true);
      if (!countdownInteractionIgnored(true, el(false))) s = countdownStep(s, { type: "interact" });
    }
    expect(s).toEqual({ remaining: 7, stopped: false, fired: false });
    for (let i = 0; i < 6; i++) s = tick(s, false);
    expect(s).toEqual({ remaining: 1, stopped: false, fired: false });
    expect(tick(s, false)).toEqual({ remaining: 0, stopped: false, fired: true });
  });
});

describe("the card detail opened from an activation asks for the pause", () => {
  it("its data says thinking", () => {
    const duel = { events: { dispatch: vi.fn() } };
    openActivatedCardDetail(duel as never, { id: 5, name: "X", desc: "d" } as never, []);
    expect(duel.events.dispatch.mock.calls[0][1].data.thinking).toBe(true);
  });
});

describe("held OK in a manual duel waits while the detail is open", () => {
  const duelWith = (detailThinking: boolean) => {
    const log: string[] = [];
    const duel: any = Object.create(YGODuel.prototype);
    Object.assign(duel, {
      detailThinking,
      continuousAccept: true,
      client: { type: YGOClientType.PLAYER },
      perspective: { playerIndex: 0 },
      ygo: { options: {}, state: { turnPriority: 0 } },
      passPriority: () => log.push("passPriority"),
    });
    return { duel, log };
  };
  it("no pass while it's open; on close it passes if the priority is still ours", () => {
    const { duel, log } = duelWith(true);
    duel.autoPassHeldPriority();
    expect(log).toEqual([]);
    duel.detailThinking = false;
    duel.autoPassHeldPriority();
    expect(log).toEqual(["passPriority"]);
  });
  it("closed: passes as before; not our priority: nothing", () => {
    const { duel, log } = duelWith(false);
    duel.autoPassHeldPriority();
    expect(log).toEqual(["passPriority"]);
    duel.ygo.state.turnPriority = 1;
    duel.autoPassHeldPriority();
    expect(log).toEqual(["passPriority"]);
  });
  it("an engine room (bot duel): held OK never passes here (the server's chain stops do), open or not", () => {
    const { duel, log } = duelWith(false);
    duel.continuousAccept = false;
    duel.ygo.options = { botDuel: true, assistedMode: true };
    duel.autoPassHeldPriority();
    expect(log).toEqual([]);
  });
});
