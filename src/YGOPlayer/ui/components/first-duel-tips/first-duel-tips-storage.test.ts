import { describe, expect, it } from "vitest";
import {
  FIRST_DUEL_TIPS,
  FIRST_DUEL_TIPS_KEY,
  dismissFirstDuelTips,
  duelTipsKind,
  firstTimerForTips,
  hasDismissedFirstDuelTips,
  readFirstTimerForTips,
  shouldOfferFirstDuelTips,
  tipBody,
} from "./first-duel-tips-storage";
import { FIRST_TURN_NUDGE_KEY } from "../../first-turn-nudge";
import { BOT_DUELS_FINISHED_KEY } from "../../turn-hint";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

const throwingStorage = {
  getItem: () => { throw new Error("blocked"); },
  setItem: () => { throw new Error("blocked"); },
};

describe("first-duel tips storage", () => {
  it("is not dismissed until dismissed, separately per kind of duel", () => {
    const storage = memoryStorage();
    expect(hasDismissedFirstDuelTips("solo", storage)).toBe(false);
    dismissFirstDuelTips("solo", storage);
    expect(storage.getItem(`${FIRST_DUEL_TIPS_KEY}:solo`)).toBe("1");
    expect(hasDismissedFirstDuelTips("solo", storage)).toBe(true);
    expect(hasDismissedFirstDuelTips("bot", storage)).toBe(false);
  });

  it("never throws when storage is blocked or missing", () => {
    expect(hasDismissedFirstDuelTips("bot", throwingStorage)).toBe(false);
    expect(() => dismissFirstDuelTips("bot", throwingStorage)).not.toThrow();
    expect(hasDismissedFirstDuelTips("bot", null)).toBe(false);
    expect(() => dismissFirstDuelTips("bot", null)).not.toThrow();
  });
});

describe("shouldOfferFirstDuelTips", () => {
  it("offers tips to seated players in a live duel only", () => {
    expect(shouldOfferFirstDuelTips({ isPlayerClient: true, gameMode: "DUEL" })).toBe(true);
    expect(shouldOfferFirstDuelTips({ isPlayerClient: true, gameMode: "REPLAY" })).toBe(false);
    expect(shouldOfferFirstDuelTips({ isPlayerClient: false, gameMode: "DUEL" })).toBe(false);
  });

  it("keeps every tour short", () => {
    for (const tips of Object.values(FIRST_DUEL_TIPS)) {
      expect(tips.length).toBeGreaterThanOrEqual(3);
      expect(tips.length).toBeLessThanOrEqual(4);
    }
  });

  it("a touch screen gets tap words: no click, no keys", () => {
    for (const tips of Object.values(FIRST_DUEL_TIPS)) {
      for (const tip of tips) expect(tipBody(tip, true)).not.toMatch(/click|keyboard|\bSpace\b/i);
    }
    expect(FIRST_DUEL_TIPS.bot.map((tip) => tipBody(tip, false)).join(" ")).toMatch(/Click the phase marker.*Space picks/);
  });

  it("picks the tips for the kind of duel", () => {
    expect(duelTipsKind({ engineRoom: true, controlsBothSides: false })).toBe("bot");
    expect(duelTipsKind({ engineRoom: false, controlsBothSides: true })).toBe("solo");
    expect(duelTipsKind({ engineRoom: false, controlsBothSides: false })).toBe("pvp");
  });
});

describe("first-duel tips: first-timers only (the Your turn banner's rule)", () => {
  it("shows for a fresh guest and a fresh logged-in player", () => {
    expect(firstTimerForTips({ nudgeRetired: false, loggedIn: false, botDuelsFinished: 0 })).toBe(true);
    expect(firstTimerForTips({ nudgeRetired: false, loggedIn: true, botDuelsFinished: 0 })).toBe(true);
    expect(readFirstTimerForTips({ loggedIn: false }, memoryStorage())).toBe(true);
    expect(readFirstTimerForTips({ loggedIn: true }, memoryStorage())).toBe(true);
  });

  it("never for a logged-in player with 3 or more bot duels", () => {
    expect(firstTimerForTips({ nudgeRetired: false, loggedIn: true, botDuelsFinished: 3 })).toBe(false);
    const storage = memoryStorage();
    storage.setItem(BOT_DUELS_FINISHED_KEY, "3");
    expect(readFirstTimerForTips({ loggedIn: true }, storage)).toBe(false);
    storage.setItem(BOT_DUELS_FINISHED_KEY, "12");
    expect(readFirstTimerForTips({ loggedIn: true }, storage)).toBe(false);
  });

  it("retires after one finished duel, guests too", () => {
    expect(firstTimerForTips({ nudgeRetired: false, loggedIn: false, botDuelsFinished: 1 })).toBe(false);
    const storage = memoryStorage();
    storage.setItem(BOT_DUELS_FINISHED_KEY, "1");
    expect(readFirstTimerForTips({ loggedIn: false }, storage)).toBe(false);
    const done = memoryStorage();
    done.setItem(FIRST_TURN_NUDGE_KEY, "done");
    expect(readFirstTimerForTips({ loggedIn: false }, done)).toBe(false);
  });

  it("retires with the banner: after 6 shown turns or its ✕, not before", () => {
    const storage = memoryStorage();
    storage.setItem(FIRST_TURN_NUDGE_KEY, "5");
    expect(readFirstTimerForTips({ loggedIn: false }, storage)).toBe(true);
    storage.setItem(FIRST_TURN_NUDGE_KEY, "6");
    expect(readFirstTimerForTips({ loggedIn: false }, storage)).toBe(false);
    storage.setItem(FIRST_TURN_NUDGE_KEY, "dismissed");
    expect(readFirstTimerForTips({ loggedIn: false }, storage)).toBe(false);
    expect(firstTimerForTips({ nudgeRetired: true, loggedIn: false, botDuelsFinished: 0 })).toBe(false);
  });

  it("blocked or missing storage counts as a first-timer, never an error", () => {
    expect(readFirstTimerForTips({ loggedIn: true }, throwingStorage)).toBe(true);
    expect(readFirstTimerForTips({ loggedIn: false }, null)).toBe(true);
  });
});
