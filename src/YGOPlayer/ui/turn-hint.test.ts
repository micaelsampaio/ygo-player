import { describe, expect, it } from "vitest";
import {
  BOT_DUELS_FINISHED_KEY, autoAdvanceRow, countBotDuelFinished, finishedDuelRetiresHint, isNewToBotDuels,
  publicChainTopName, readBotDuelsFinished, turnHintFor, turnHintsEligible, type TurnHintInput,
} from "./turn-hint";
import type { OptionRow, Section } from "./assist-sections";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

const own: TurnHintInput = {
  phase: "Draw", pending: "idle", isLocalTurn: true, hasPrompt: false,
  nextPhaseLabel: "Standby Phase", canPass: false, playedName: null, botDuel: true,
};
const botWindow: TurnHintInput = { ...own, phase: "Standby", pending: "chain", isLocalTurn: false, canPass: true, nextPhaseLabel: null };

describe("turnHintFor", () => {
  it("Draw / Standby: tap the Next Phase row to reach the Main Phase", () => {
    expect(turnHintFor(own)).toEqual({
      kind: "draw", action: "next-phase", actionLabel: "Standby Phase",
      text: "Your turn. Tap Standby Phase (or Space) to go to your Main Phase.",
    });
    expect(turnHintFor({ ...own, phase: "Standby", nextPhaseLabel: "Main Phase 1" })?.text)
      .toBe("Your turn. Tap Main Phase 1 (or Space) to go to your Main Phase.");
  });

  it("on a touch screen Space isn't named", () => {
    expect(turnHintFor({ ...own, touch: true })?.text).toBe("Your turn. Tap Standby Phase to go to your Main Phase.");
    expect(turnHintFor({ ...own, pending: "chain", canPass: true, passLabel: "Continue", chainLength: 0, nextPhaseLabel: null, touch: true })?.text)
      .toBe("Your turn. Tap Continue to go to your Main Phase.");
  });

  it("an open window in your Draw / Standby Phase (a card you could activate): Continue moves on", () => {
    expect(turnHintFor({ ...own, pending: "chain", canPass: true, passLabel: "Continue", chainLength: 0, nextPhaseLabel: null })).toEqual({
      kind: "draw", action: "pass", actionLabel: "Continue",
      text: "Your turn. Tap Continue (or Space) to go to your Main Phase.",
    });
    // Something on the chain: that's the dialog's question, not the banner's.
    expect(turnHintFor({ ...own, pending: "chain", canPass: true, passLabel: "Don't respond", chainLength: 1 })).toBeNull();
  });

  it("Main Phase: play a glowing card, or End Turn", () => {
    for (const phase of ["Main Phase 1", "Main Phase 2"]) {
      expect(turnHintFor({ ...own, phase, nextPhaseLabel: "Battle Phase" })).toEqual({
        kind: "main", action: "end-turn", actionLabel: "End Turn",
        text: "Your turn: tap a glowing card in your hand to play it, or End Turn when you're done.",
      });
    }
  });

  it("a challenge that fails at the turn's end: go and attack, never End Turn", () => {
    expect(turnHintFor({ ...own, phase: "Main Phase 1", nextPhaseLabel: "Battle Phase", endTurnFails: true })).toEqual({
      kind: "main", action: "next-phase", actionLabel: "Battle Phase",
      text: "Your turn: tap a glowing card to use it, or go to the Battle Phase to attack.",
    });
    for (const nextPhaseLabel of ["End Phase", null]) {
      expect(turnHintFor({ ...own, phase: "Main Phase 2", nextPhaseLabel, endTurnFails: true })).toBeNull();
    }
  });

  it("the bot's chain window names the card it played, with Don't respond", () => {
    expect(turnHintFor({ ...botWindow, playedName: "Mulcharmy Purulia" })).toEqual({
      kind: "chain", action: "pass", actionLabel: "Don't respond",
      text: "The bot played Mulcharmy Purulia. You can answer with a card, or tap Don't respond to let it continue.",
    });
  });

  it("names nothing when the card isn't public", () => {
    expect(turnHintFor(botWindow)?.text).toBe("The bot is waiting on you. You can answer with a card, or tap Don't respond to let it continue.");
  });

  it("says opponent, not bot, with another player", () => {
    expect(turnHintFor({ ...botWindow, botDuel: false, playedName: "Ash Blossom" })?.text).toMatch(/^Your opponent played Ash Blossom\./);
  });

  it("stays quiet on a prompt, a forced window, the Battle / End Phase and the bot's open game state", () => {
    expect(turnHintFor({ ...own, hasPrompt: true })).toBeNull();
    expect(turnHintFor({ ...botWindow, hasPrompt: true })).toBeNull();
    expect(turnHintFor({ ...botWindow, canPass: false })).toBeNull();
    expect(turnHintFor({ ...own, phase: "Battle", pending: "battle" })).toBeNull();
    expect(turnHintFor({ ...own, phase: "End" })).toBeNull();
    expect(turnHintFor({ ...own, isLocalTurn: false })).toBeNull();
    // Your own turn's chain window has its dialog / panel; the banner doesn't add to it.
    expect(turnHintFor({ ...own, pending: "chain", canPass: true })).toBeNull();
    expect(turnHintFor({ ...own, nextPhaseLabel: null })).toBeNull();
  });
});

describe("publicChainTopName", () => {
  const nameOf = (code: number) => ({ 1: "Mulcharmy Purulia", 2: "Ash Blossom" } as Record<number, string>)[code];
  it("names the top link once the log shows its activation", () => {
    expect(publicChainTopName([{ code: 2 }, { code: 1 }], [{ type: "Activate", id: 2 }, { type: "Activate", id: 1 }], nameOf)).toBe("Mulcharmy Purulia");
  });
  it("names the top link that is on the board's chain, before its log arrives", () => {
    expect(publicChainTopName([{ code: 1 }], [], nameOf, [{ id: 1 }])).toBe("Mulcharmy Purulia");
    expect(publicChainTopName([{ code: 1 }], [], nameOf, [{ id: 2 }])).toBeNull();
  });
  it("names nothing hidden: code 0, no activation in the log, an unknown card, no chain", () => {
    expect(publicChainTopName([{ code: 0 }], [{ type: "Activate", id: 0 }], nameOf)).toBeNull();
    expect(publicChainTopName([{ code: 1 }], [{ type: "Set ST", id: 1 }], nameOf)).toBeNull();
    expect(publicChainTopName([{ code: 3 }], [{ type: "Activate", id: 3 }], nameOf)).toBeNull();
    expect(publicChainTopName(undefined, [], nameOf)).toBeNull();
    expect(publicChainTopName([], [], nameOf)).toBeNull();
  });
});

describe("autoAdvanceRow", () => {
  const next: OptionRow = { key: "phase:Standby", label: "Standby Phase", commandType: "Duel Phase", data: { phase: "Standby" }, count: 1, highlight: false };
  const act: OptionRow = { key: "Activate:1", label: "Pot", commandType: "Activate", data: {}, count: 1, highlight: true };
  const only: Section[] = [{ title: "Next Phase", rows: [next] }];
  const base = { botDuel: true, isPlayerClient: true, isLocalTurn: true, phase: "Draw", pending: "idle", hasPrompt: false, busy: false, sections: only };

  it("passes the Draw and Standby Phase when Next Phase is the only option", () => {
    expect(autoAdvanceRow(base)).toBe(next);
    expect(autoAdvanceRow({ ...base, phase: "Standby" })).toBe(next);
  });

  it("never with another option, a response window, a prompt or a move in flight", () => {
    expect(autoAdvanceRow({ ...base, sections: [{ title: "Quick effects", rows: [act] }, ...only] })).toBeNull();
    expect(autoAdvanceRow({ ...base, sections: [{ title: "Next Phase", rows: [next, next] }] })).toBeNull();
    expect(autoAdvanceRow({ ...base, pending: "chain" })).toBeNull();
    expect(autoAdvanceRow({ ...base, pending: "prompt" })).toBeNull();
    expect(autoAdvanceRow({ ...base, hasPrompt: true })).toBeNull();
    expect(autoAdvanceRow({ ...base, busy: true })).toBeNull();
    expect(autoAdvanceRow({ ...base, sections: [] })).toBeNull();
  });

  it("only in your own Draw / Standby Phase of a bot duel, as its player", () => {
    expect(autoAdvanceRow({ ...base, phase: "Main Phase 1" })).toBeNull();
    expect(autoAdvanceRow({ ...base, isLocalTurn: false })).toBeNull();
    expect(autoAdvanceRow({ ...base, botDuel: false })).toBeNull();
    expect(autoAdvanceRow({ ...base, isPlayerClient: false })).toBeNull();
  });
});

describe("who gets the hint", () => {
  it("guests and players with fewer than 3 finished bot duels are new", () => {
    expect(isNewToBotDuels({ loggedIn: false, finished: 10 })).toBe(true);
    expect(isNewToBotDuels({ loggedIn: true, finished: 2 })).toBe(true);
    expect(isNewToBotDuels({ loggedIn: true, finished: 3 })).toBe(false);
  });

  it("engine duels, not retired, new players; the setting can switch it off or on", () => {
    const base = { engineRoom: true, setting: null, retired: false, newToBotDuels: true };
    expect(turnHintsEligible(base)).toBe(true);
    expect(turnHintsEligible({ ...base, engineRoom: false })).toBe(false);
    expect(turnHintsEligible({ ...base, retired: true })).toBe(false);
    expect(turnHintsEligible({ ...base, newToBotDuels: false })).toBe(false);
    expect(turnHintsEligible({ ...base, setting: false })).toBe(false);
    // Switched on: shown to an experienced player too (until it retires again).
    expect(turnHintsEligible({ ...base, setting: true, newToBotDuels: false })).toBe(true);
    expect(turnHintsEligible({ ...base, setting: true, retired: true })).toBe(false);
  });

  it("a finished duel retires it once the player had a turn", () => {
    expect(finishedDuelRetiresHint({ turn: 1 })).toBe(false);
    expect(finishedDuelRetiresHint({ turn: 2 })).toBe(true);
  });

  it("counts finished bot duels, and never throws on blocked storage", () => {
    const s = memory();
    expect(readBotDuelsFinished(s)).toBe(0);
    countBotDuelFinished(s);
    expect(countBotDuelFinished(s)).toBe(2);
    expect(s.getItem(BOT_DUELS_FINISHED_KEY)).toBe("2");
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(readBotDuelsFinished(broken)).toBe(0);
    expect(() => countBotDuelFinished(broken)).not.toThrow();
  });
});
