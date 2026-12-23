import { describe, expect, it } from "vitest";
import { assistPanelTitle, mustStayOpen, opponentWaitingText, passLabel, respondSectionTitle, timingMoment, yourChainLinkText } from "./assist-respond";

describe("opponentWaitingText", () => {
  it("tells the viewer the bot's turn is paused for their response or choice", () => {
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true }))
      .toBe("The bot's turn is paused: chain a card, or choose Don't respond.");
    expect(opponentWaitingText({ pending: "prompt", isLocalTurn: false, botDuel: true }))
      .toBe("The bot's turn is paused until you make this choice.");
  });

  it("names the opponent outside bot duels", () => {
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: false })).toMatch(/^Your opponent is waiting/);
  });

  it("says nothing on the viewer's own turn or without a decision", () => {
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: true, botDuel: true })).toBeNull();
    expect(opponentWaitingText({ pending: "idle", isLocalTurn: false, botDuel: true })).toBeNull();
    expect(opponentWaitingText({ pending: null, isLocalTurn: false, botDuel: true })).toBeNull();
  });
});

describe("assistPanelTitle / mustStayOpen", () => {
  it("titles the panel by what the engine waits on", () => {
    expect(assistPanelTitle({ pending: "prompt", isLocalTurn: true })).toBe("Your choice");
    expect(assistPanelTitle({ pending: "chain", isLocalTurn: false })).toBe("Respond");
    expect(assistPanelTitle({ pending: "chain", isLocalTurn: true })).toBe("Your options");
    expect(assistPanelTitle({ pending: "idle", isLocalTurn: true })).toBe("Your options");
  });

  it("keeps the panel open for a held prompt and an opponent's-turn chain window", () => {
    expect(mustStayOpen({ pending: "prompt", isLocalTurn: true })).toBe(true);
    expect(mustStayOpen({ pending: "chain", isLocalTurn: false })).toBe(true);
    expect(mustStayOpen({ pending: "chain", isLocalTurn: true })).toBe(false);
    expect(mustStayOpen({ pending: "idle", isLocalTurn: false })).toBe(false);
  });
});

describe("chain-aware wording", () => {
  it("says Don't respond only when there is a chain link to respond to", () => {
    expect(passLabel(2)).toBe("Don't respond");
    expect(passLabel(0)).toBe("Continue");
    expect(passLabel(undefined)).toBe("Don't respond");
    expect(respondSectionTitle(1)).toBe("Respond to chain link 1");
    expect(respondSectionTitle(0)).toBe("Activate now");
    expect(respondSectionTitle(undefined)).toBe("Respond");
    expect(respondSectionTitle(1, "Fairy Tail - Luna")).toBe("Respond to Fairy Tail - Luna's effect (chain link 1)");
    // Nothing on the chain, but a summon just happened: the title names it, not a chain link.
    expect(respondSectionTitle(0, undefined, 0, "the Normal Summon of Blazing Cartesia, the Virtuous")).toBe("Respond to the Normal Summon of Blazing Cartesia, the Virtuous");
    expect(yourChainLinkText(0)).toBe("Your card would be chain link 1");
    expect(yourChainLinkText(1)).toBe("Your card would be chain link 2");
    expect(yourChainLinkText(undefined)).toBeNull();
    // An open window names the phase moment the engine opened it at.
    expect(respondSectionTitle(0, undefined, 0x4)).toBe("End of Main Phase: activate a card?");
    expect(respondSectionTitle(0, undefined, 0x20 | 0x8000)).toBe("End Phase: activate a card?");
    expect(respondSectionTitle(0, undefined, 0x40)).toBe("Activate now");
    // A chain link keeps its own title whatever the timing.
    expect(respondSectionTitle(2, "Ash", 0x4)).toBe("Respond to Ash's effect (chain link 2)");
  });

  it("words the waiting line and title by the chain", () => {
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true, chainLength: 1 }))
      .toBe("The bot's turn is paused: respond to chain link 1, or choose Don't respond.");
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true, chainLength: 0 }))
      .toBe("The bot's turn is paused: activate a card now, or choose Don't respond.");
    // Between two players the window sits in the panel, where the button is Continue.
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: false, chainLength: 0 }))
      .toBe("Your opponent is waiting: activate a card now, or choose Continue.");
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true, chainLength: 1, respondingTo: "Fairy Tail - Luna" }))
      .toBe("The bot's turn is paused: respond to Fairy Tail - Luna's effect (chain link 1), or choose Don't respond.");
    expect(assistPanelTitle({ pending: "chain", isLocalTurn: false, chainLength: 0 })).toBe("Your options");
    expect(assistPanelTitle({ pending: "chain", isLocalTurn: false, chainLength: 3 })).toBe("Respond");
  });
});

describe("timingMoment with the board's phase", () => {
  it("names a stale Draw / Standby Phase hint by the phase the board shows", () => {
    expect(timingMoment(0x1, "Main Phase 1")).toBe("Main Phase 1");
    expect(timingMoment(0x2, "Standby")).toBe("Standby Phase");
    expect(timingMoment(0x2)).toBe("Standby Phase");
    // Other moments keep their own name.
    expect(timingMoment(0x4, "Main Phase 1")).toBe("End of Main Phase");
  });
});

describe("opponentWaitingText once the window is answered", () => {
  it("is gone while the answer is in flight or the next answer waits for the bot's moves (the bot resumed)", () => {
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true, chainLength: 1, settled: true })).toBeNull();
    expect(opponentWaitingText({ pending: "prompt", isLocalTurn: false, botDuel: true, settled: true })).toBeNull();
    expect(opponentWaitingText({ pending: "chain", isLocalTurn: false, botDuel: true, chainLength: 1, settled: false })).toMatch(/^The bot's turn is paused/);
  });
});
