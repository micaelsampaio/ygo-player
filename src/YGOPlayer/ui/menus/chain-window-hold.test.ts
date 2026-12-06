import { describe, expect, it } from "vitest";
import { classifyAnswer } from "./chain-window-hold";
import { createAnimationGate } from "./animation-gate";
import { decisionKey } from "../../domain/coach";
import type { AssistQueryResult } from "../../domain/assist-query";

// The bot's turn: Dracotail Faimena on the chain, Ivo can chain Oni of Shara (item 27, room 9d1ff909).
const faimena = (chainLength = 1, extra: Record<string, unknown> = {}): AssistQueryResult => ({
  available: true, pending: "chain",
  respond: { chainLength, chain: [{ code: 1498449 }], activatable: [{ code: 95136979, loc: 2, seq: 0 }], ...extra },
} as unknown as AssistQueryResult);
const urgula = (): AssistQueryResult => ({
  available: true, pending: "chain",
  respond: { chainLength: 1, chain: [{ code: 70871153 }], activatable: [{ code: 95136979, loc: 2, seq: 0 }] },
} as unknown as AssistQueryResult);
const base = { boardChainLength: 1, aheadSince: 0, now: 10_000, maxAheadMs: 3000 };

describe("the panel's answers while a decision is on screen (item 27)", () => {
  it("the same decision asked again is kept at once: no hold, even ahead of the board", () => {
    const shown = faimena();
    // The 3 s re-check / a notice re-query: a new object, the same decision.
    expect(classifyAnswer({ ...base, options: faimena(), shownKey: decisionKey(shown) }).action).toBe("keep");
    // The board never showed the chain link (its chain is shorter): still kept, never hidden again.
    expect(classifyAnswer({ ...base, options: faimena(), shownKey: decisionKey(shown), boardChainLength: 0 }).action).toBe("keep");
  });

  it("a new decision ahead of the board waits for it, up to the cap, then shows", () => {
    const first = classifyAnswer({ ...base, options: faimena(), shownKey: null, boardChainLength: 0 });
    expect(first).toEqual({ action: "wait-for-board", aheadSince: 10_000 });
    expect(classifyAnswer({ ...base, options: faimena(), shownKey: null, boardChainLength: 0, aheadSince: 10_000, now: 12_000 }).action).toBe("wait-for-board");
    expect(classifyAnswer({ ...base, options: faimena(), shownKey: null, boardChainLength: 0, aheadSince: 10_000, now: 13_000 })).toEqual({ action: "offer", aheadSince: 0 });
  });

  it("a different decision is offered (it supersedes the one on screen), and so is none", () => {
    expect(classifyAnswer({ ...base, options: urgula(), shownKey: decisionKey(faimena()) }).action).toBe("offer");
    expect(classifyAnswer({ ...base, options: { available: false }, shownKey: decisionKey(faimena()) }).action).toBe("offer");
    expect(classifyAnswer({ ...base, options: null, shownKey: decisionKey(faimena()) }).action).toBe("offer");
  });

  it("once answered (shownKey forgotten), an identical next window is a new decision", () => {
    expect(classifyAnswer({ ...base, options: faimena(), shownKey: null }).action).toBe("offer");
  });

  it("lifecycle: the dialog stays up through re-checks, closes on a new decision", () => {
    // A tiny model of the panel: shown = what the dialog draws, hidden = held; seq = new decisions.
    let animating = false;
    let shownKey: string | null = null;
    let shown: AssistQueryResult | null = null;
    let seq = 0;
    let held = false;
    let aheadSince = 0;
    const gate = createAnimationGate<AssistQueryResult>(() => animating, (next) => { shownKey = decisionKey(next); shown = next; seq++; held = false; });
    const answer = (options: AssistQueryResult, now: number, boardChainLength = 0) => {
      const a = classifyAnswer({ options, shownKey, boardChainLength, aheadSince, now, maxAheadMs: 3000 });
      aheadSince = a.aheadSince;
      if (a.action === "wait-for-board") { held = true; return; }
      if (a.action === "keep") { gate.drop(); shown = options; held = false; return; }
      if (!gate.offer(options)) held = true;
    };
    const dialogUp = () => !held && shown !== null && (shown as { pending?: string }).pending === "chain";

    answer(faimena(), 1000);
    expect(dialogUp()).toBe(false); // ahead of the board: waits
    answer(faimena(), 4000);
    expect(dialogUp()).toBe(true);
    const windowSeq = seq;
    // 3 s re-checks, a notice re-query mid-animation: the same window, never hidden, the same seq
    // (the countdown's key), so it isn't restarted.
    for (const now of [6000, 9000, 12000]) {
      animating = now === 9000;
      answer(faimena(), now);
      expect(dialogUp()).toBe(true);
      expect(seq).toBe(windowSeq);
    }
    animating = false;
    // Answered (the auto-pass or a click): forgotten; the bot's next effect is a new window.
    shownKey = null;
    answer(urgula(), 20_000, 1);
    expect(dialogUp()).toBe(true);
    expect(seq).toBe(windowSeq + 1);
  });
});
