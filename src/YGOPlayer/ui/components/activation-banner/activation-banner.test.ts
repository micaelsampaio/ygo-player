import { describe, expect, it } from "vitest";
import { HIDDEN_CARD_ID } from "ygo-core";
import {
  ACTIVATION_BANNER_MS,
  activationBanner,
  bannerTopUnderHud,
  activationBannerMs,
  activationTitle,
  isHiddenActivation,
  pushActivationBanner,
} from "./activation-banner";

const on = { isOpponent: true, enabled: true, recovering: false };

describe("activationBanner", () => {
  it("names the opponent's card, with its kind and chain link", () => {
    expect(activationBanner({ cardId: 1, name: "Mirror Force", frameType: "trap", player: 1, chainLink: 2 }, on))
      .toEqual({ kind: "trap", label: "Opponent activated a Trap", name: "Mirror Force", chainLink: 2 });
    expect(activationBanner({ cardId: 2, name: "Pot of Greed", frameType: "spell", player: 1 }, on))
      .toEqual({ kind: "spell", label: "Opponent activated a Spell", name: "Pot of Greed", chainLink: undefined });
    expect(activationBanner({ cardId: 3, name: "Ash Blossom & Joyous Spring", frameType: "effect", player: 1 }, on)?.label)
      .toBe("Opponent activated an effect");
  });

  it("a Pendulum Monster placed as a scale is no effect: no chain link, no effect text (DU-12)", () => {
    expect(activationBanner({ cardId: 4, name: "Flash Knight", frameType: "normal_pendulum", player: 1, chainLink: 1, desc: "Once per turn: draw.", scale: true }, on))
      .toEqual({ kind: "effect", label: "Opponent placed a Pendulum Scale", name: "Flash Knight" });
  });

  it("none for the viewer's own side, with the setting off, or while recovering", () => {
    const event = { cardId: 1, name: "Mirror Force", frameType: "trap", player: 0 };
    expect(activationBanner(event, { ...on, isOpponent: false })).toBeNull();
    expect(activationBanner(event, { ...on, enabled: false })).toBeNull();
    expect(activationBanner(event, { ...on, recovering: true })).toBeNull();
  });

  it("never names a card the viewer can't see", () => {
    expect(isHiddenActivation({ cardId: HIDDEN_CARD_ID, name: "Secret" })).toBe(true);
    expect(isHiddenActivation({ cardId: 5, name: "" })).toBe(true);
    expect(isHiddenActivation({ cardId: 5 })).toBe(true);
    expect(activationBanner({ cardId: HIDDEN_CARD_ID, name: "Secret", player: 1 }, on)).toBeNull();
    expect(isHiddenActivation({ cardId: 5, name: "Raigeki" })).toBe(false);
  });
});

describe("activationTitle", () => {
  it("adds the chain link after the name", () => {
    expect(activationTitle({ name: "Mirror Force", chainLink: 2 })).toBe("Mirror Force · CL 2");
    expect(activationTitle({ name: "Mirror Force" })).toBe("Mirror Force");
  });
});

describe("pushActivationBanner", () => {
  it("keeps the newest first, at most three", () => {
    let list: number[] = [];
    for (const n of [1, 2, 3, 4]) list = pushActivationBanner(list, n);
    expect(list).toEqual([4, 3, 2]);
  });
});

describe("activationBannerMs", () => {
  it("is shorter at a faster game speed, never longer than at 1x", () => {
    expect(activationBannerMs(1)).toBe(ACTIVATION_BANNER_MS);
    expect(activationBannerMs(2)).toBe(ACTIVATION_BANNER_MS / 2);
    expect(activationBannerMs(0.5)).toBe(ACTIVATION_BANNER_MS);
    expect(activationBannerMs(undefined)).toBe(ACTIVATION_BANNER_MS);
  });
});

describe("activation banner text", () => {
  it("carries the card's effect text, whitespace collapsed", async () => {
    const { activationBanner } = await import("./activation-banner");
    const b = activationBanner({ cardId: 1, name: "Eclipse Twins", player: 1, desc: "Line one.\n\nLine  two." }, { isOpponent: true, enabled: true, recovering: false });
    expect(b?.text).toBe("Line one. Line two.");
    expect(activationBanner({ cardId: 1, name: "X", player: 1 }, { isOpponent: true, enabled: true, recovering: false })?.text).toBeUndefined();
  });
});

describe("bannerTopUnderHud", () => {
  it("sits the banners just under the opponent's HUD", () => {
    expect(bannerTopUnderHud({ bottom: 140 }, { top: 20 })).toBe(128);
  });
  it("leaves the stylesheet's top when there is no HUD to measure", () => {
    expect(bannerTopUnderHud(null, { top: 0 })).toBeNull();
    expect(bannerTopUnderHud({ bottom: 0 }, { top: 0 })).toBeNull();
  });
});

describe("the banner's text is the activated effect (item 54)", () => {
  it("the Activate handler passes the chosen clause as desc; the banner shows it whole", async () => {
    const { activatedEffectText } = await import("../../../domain/activated-effect");
    const card = {
      id: 59921227, name: "Blitzclique - Alternator", frameType: "trap", race: "Continuous",
      desc: "Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control. You can only use each of the following effects of \"Blitzclique - Alternator\" once per turn. You can shuffle 1 other \"Blitzclique\" card from your hand or face-up field into the Deck; add 1 Thunder monster with a different name from your Deck to your hand. You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand.",
    };
    const desc = activatedEffectText(card, { zone: "S2-2", previousPosition: "facedown" });
    const b = activationBanner({ cardId: card.id, name: card.name, frameType: "trap", player: 1, chainLink: 2, desc }, on);
    expect(b?.text).toBe("Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control.");
    expect(b?.text).not.toMatch(/…$/);
  });
  it("a hidden activation gets neither banner nor text", async () => {
    const { activatedEffectText } = await import("../../../domain/activated-effect");
    expect(activatedEffectText({ id: HIDDEN_CARD_ID, name: "Secret", desc: "Draw 2." }, { zone: "S2-1" })).toBeUndefined();
    expect(activationBanner({ cardId: HIDDEN_CARD_ID, name: "Secret", player: 1, desc: "Draw 2." }, on)).toBeNull();
  });
});
