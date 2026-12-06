import { describe, expect, it } from "vitest";
import { countdownAnnouncement, countdownStep, countdownText, startCountdown, type CountdownState } from "./auto-pass-countdown";

const tick = (s: CountdownState, paused = false) => countdownStep(s, { type: "tick", paused });

describe("the chain window's Don't respond countdown", () => {
  it("counts down from 10 and fires once at 0", () => {
    let s = startCountdown(10);
    for (let i = 0; i < 9; i++) s = tick(s);
    expect(s).toEqual({ remaining: 1, stopped: false, fired: false });
    s = tick(s);
    expect(s).toEqual({ remaining: 0, stopped: false, fired: true });
    expect(tick(s)).toBe(s);
  });

  it("stops for good on any interaction with the dialog or the board", () => {
    let s = tick(tick(startCountdown(10)));
    s = countdownStep(s, { type: "interact" });
    expect(s.stopped).toBe(true);
    for (let i = 0; i < 20; i++) s = tick(s);
    expect(s).toMatchObject({ remaining: 8, fired: false });
  });

  it("holds while a move is in flight", () => {
    const s = tick(startCountdown(10));
    expect(tick(s, true)).toBe(s);
  });

  it("a new window starts it again", () => {
    const stopped = countdownStep(startCountdown(10), { type: "interact" });
    expect(countdownStep(stopped, { type: "reset", seconds: 10 })).toEqual(startCountdown(10));
  });

  it("says it in plain words, and once for a screen reader", () => {
    expect(countdownText(7)).toBe("Letting it continue in 7 s. Tap anything to take your time.");
    expect(countdownAnnouncement(startCountdown(10), 10)).toBe("If you do nothing, Don't respond is picked in 10 seconds.");
    expect(countdownAnnouncement(countdownStep(startCountdown(10), { type: "interact" }), 10)).toBe("Countdown stopped. Take your time.");
  });
});

describe("the countdown belongs to one window (item 27)", () => {
  it("a remount of the same window resumes its count; another window, or length, starts fresh", async () => {
    const { initialCountdown } = await import("./auto-pass-countdown");
    const kept = { remaining: 6, stopped: false, fired: false };
    const memory = { current: { key: "7|Respond|a,pass", seconds: 10, state: kept } };
    expect(initialCountdown(10, "7|Respond|a,pass", memory)).toEqual(kept);
    expect(initialCountdown(10, "8|Respond|a,pass", memory)).toEqual(startCountdown(10));
    expect(initialCountdown(8, "7|Respond|a,pass", memory)).toEqual(startCountdown(8));
    expect(initialCountdown(10, "7|Respond|a,pass", null)).toEqual(startCountdown(10));
  });

  it("ticks and touches meant for another window are dropped; a reset moves it to the new one", async () => {
    const { keyedCountdownStep } = await import("./auto-pass-countdown");
    const a = { key: "A", state: startCountdown(10) };
    expect(keyedCountdownStep(a, { key: "B", event: { type: "tick", paused: false } })).toBe(a);
    expect(keyedCountdownStep(a, { key: "B", event: { type: "interact" } })).toBe(a);
    expect(keyedCountdownStep(a, { key: "A", event: { type: "tick", paused: false } }).state.remaining).toBe(9);
    const half = { key: "A", state: { remaining: 4, stopped: true, fired: false } };
    expect(keyedCountdownStep(half, { key: "B", event: { type: "reset", seconds: 10 } })).toEqual({ key: "B", state: startCountdown(10) });
  });
});
