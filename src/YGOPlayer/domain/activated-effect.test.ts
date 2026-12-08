import { describe, expect, it } from "vitest";
import { HIDDEN_CARD_ID } from "ygo-core";
import { activatedEffectText, effectClauses, sentences } from "./activated-effect";

// Card texts as the card data has them (TCG wording, \r\n line breaks).
const ALTERNATOR = {
  id: 59921227, name: "Blitzclique - Alternator", frameType: "trap", race: "Continuous",
  desc: "Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control. You can only use each of the following effects of \"Blitzclique - Alternator\" once per turn. You can shuffle 1 other \"Blitzclique\" card from your hand or face-up field into the Deck; add 1 Thunder monster with a different name from your Deck to your hand. You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand.",
};
const RETURN_STROKE = {
  id: 23526128, name: "Blitzclique - Return Stroke", frameType: "trap", race: "Continuous",
  desc: "\"Blitzclique\" monsters you control cannot be destroyed by your opponent's card effects. You can only use each of the following effects of \"Blitzclique - Return Stroke\" once per turn. When your opponent activates a Spell Card or effect: You can return 1 \"Blitzclique\" monster you control to the hand; negate that effect, and if you do, destroy that card. You can banish this card from your GY, then target 1 \"Blitzclique\" monster in your field or GY; return it to the hand.",
};
const MALISS_TB11 = {
  id: 57111661, name: "Maliss <C> TB-11", frameType: "trap", race: "Normal",
  desc: "You can activate this card the turn it was Set, by banishing 1 face-up \"Maliss\" monster you control. Special Summon 1 \"Maliss\" monster from your Deck, or if your opponent controls 3 or more cards, you can Special Summon 1 \"Maliss\" Link Monster from your Extra Deck instead. For the rest of this turn, that Summoned monster cannot attack and neither player can activate its effects. You can only activate 1 \"Maliss TB-11\" per turn.",
};
const CHESSY_CAT = {
  id: 96676583, name: "Maliss <P> Chessy Cat", frameType: "effect", race: "Cyberse",
  desc: "Any monster destroyed by battle with a \"Maliss\" Link Monster that points to this card is banished. You can only use each of the following effects of \"Maliss Chessy Cat\" once per turn. During your Main Phase: You can banish 1 \"Maliss\" card from your hand, then you can draw 2 cards. If this card is banished: You can pay 300 LP; Special Summon it, also you cannot Special Summon from the Extra Deck for the rest of this turn, except Link Monsters.",
};
const WHITE_BINDER = {
  id: 95454996, name: "Maliss <Q> White Binder", frameType: "link", race: "Cyberse",
  desc: "2+ monsters, including a \"Maliss\" monster\r\nIf this card is Special Summoned: You can target up to 3 cards in any GY(s); banish them. During your Main Phase: You can Set 1 \"Maliss\" Trap from your Deck or GY. If this card is banished: You can pay 900 LP; Special Summon it, then you can draw 1 card. You can only use each effect of \"Maliss White Binder\" once per turn.",
};
const SHARVARA = {
  id: 41165831, name: "Unchained Soul of Sharvara", frameType: "effect", race: "Fiend",
  desc: "During the Main Phase, if this card is in your hand (Quick Effect): You can target 1 Fiend monster or 1 face-down card you control; destroy it, and if you do, Special Summon this card, but while it is face-up in the Monster Zone, you cannot Special Summon monsters, except Fiend monsters. If this card is sent to the GY: You can Set 1 \"Unchained\" Spell/Trap directly from your Deck. You can only use each effect of \"Unchained Soul of Sharvara\" once per turn.",
};
const ARUHA = {
  id: 26236560, name: "Unchained Twins - Aruha", frameType: "effect", race: "Fiend",
  desc: "You can target 1 card you control; you cannot Special Summon monsters for the rest of this turn, except Fiend monsters, also destroy the targeted card, and if you do, Special Summon this card from your hand. If this card on the field is destroyed by card effect, except \"Unchained Twins - Aruha\", or by battle: You can Special Summon 1 \"Unchained\" monster from your hand or Deck, except \"Unchained Twins - Aruha\". You can only use each effect of \"Unchained Twins - Aruha\" once per turn.",
};
const FUWALOS = {
  id: 42141493, name: "Mulcharmy Fuwalos", frameType: "effect", race: "Winged Beast",
  desc: "If you control no cards (Quick Effect): You can discard this card; apply these effects this turn.\r\n● Each time your opponent Special Summons a monster(s) from the Deck and/or Extra Deck, immediately draw 1 card.\r\n● Once, during this End Phase, if the number of cards in your hand is more than the number of cards your opponent controls +6, you must randomly shuffle cards from your hand into the Deck so the number in your hand equals the number your opponent controls +6.\r\nYou can only activate 1 other \"Mulcharmy\" monster effect, the turn you activate this effect.",
};
const MIRROR_FORCE = {
  id: 44095762, name: "Mirror Force", frameType: "trap", race: "Normal",
  desc: "When an opponent's monster declares an attack: Destroy all your opponent's Attack Position monsters.",
};
const IMPERMANENCE = {
  id: 10045474, name: "Infinite Impermanence", frameType: "trap", race: "Normal",
  desc: "Target 1 face-up monster your opponent controls; negate its effects (until the end of this turn), then, if this card was Set before activation and is on the field at resolution, for the rest of this turn all other Spell/Trap effects in this column are negated. If you control no cards, you can activate this card from your hand.",
};

const collapse = (s: string) => s.replace(/\s+/g, " ").trim().replace(/ ?● ?/g, "\n● ");
const setTrap = { zone: "S-2", previousPosition: "facedown" } as const;
const faceUpOnField = (zone: string) => ({ zone, previousPosition: "faceup" });

describe("sentences", () => {
  it("cuts at full stops outside quotes and brackets; a ● line is one unit", () => {
    expect(sentences('Add "Mr. X" to your hand (if you can. really). Then draw.')).toEqual(['Add "Mr. X" to your hand (if you can. really).', "Then draw."]);
    expect(sentences(FUWALOS.desc)).toHaveLength(4);
  });
});

describe("effectClauses", () => {
  it("one clause per effect, the shared once-per-turn rule on each it covers", () => {
    const c = effectClauses(ALTERNATOR.desc);
    expect(c.map((x) => x.activated)).toEqual([false, true, true]);
    expect(c[2].from).toEqual(["GY"]);
    expect(c[1].shared).toMatch(/each of the following effects/);
  });
});

describe("activatedEffectText: Blitzclique - Alternator (the screenshot)", () => {
  it("its card activation (a Set Trap flipped) is what it does face-up, not the start of the text", () => {
    expect(activatedEffectText(ALTERNATOR, setTrap)).toBe("Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control.");
  });
  it("face-up on the field: the shuffle effect, with its once-per-turn rule", () => {
    expect(activatedEffectText(ALTERNATOR, faceUpOnField("S-2"))).toBe(
      "You can shuffle 1 other \"Blitzclique\" card from your hand or face-up field into the Deck; add 1 Thunder monster with a different name from your Deck to your hand. You can only use this effect of \"Blitzclique - Alternator\" once per turn.",
    );
  });
  it("in the GY: the banish effect", () => {
    expect(activatedEffectText(ALTERNATOR, { zone: "GY", previousPosition: "faceup" })).toBe(
      "You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand. You can only use this effect of \"Blitzclique - Alternator\" once per turn.",
    );
  });
  it("Return Stroke face-up: its negate (Quick) effect", () => {
    expect(activatedEffectText(RETURN_STROKE, faceUpOnField("S-1"))).toMatch(/^When your opponent activates a Spell Card or effect: .*destroy that card\. You can only use this effect/);
  });
});

describe("activatedEffectText: Maliss", () => {
  it("a Maliss Trap (one effect) keeps its whole text", () => {
    expect(activatedEffectText(MALISS_TB11, setTrap)).toBe(collapse(MALISS_TB11.desc));
  });
  it("Chessy Cat: the field effect on the field, the banished effect when banished", () => {
    expect(activatedEffectText(CHESSY_CAT, faceUpOnField("M-3"))).toBe(
      "During your Main Phase: You can banish 1 \"Maliss\" card from your hand, then you can draw 2 cards. You can only use this effect of \"Maliss Chessy Cat\" once per turn.",
    );
    expect(activatedEffectText(CHESSY_CAT, { zone: "B", previousPosition: "faceup" })).toMatch(/^If this card is banished: You can pay 300 LP; .* except Link Monsters\. You can only use this effect of "Maliss Chessy Cat" once per turn\.$/);
  });
  it("White Binder: no materials line; banished = its banished effect; on the field = its two field effects", () => {
    expect(activatedEffectText(WHITE_BINDER, { zone: "B" })).toBe(
      "If this card is banished: You can pay 900 LP; Special Summon it, then you can draw 1 card. You can only use this effect of \"Maliss White Binder\" once per turn.",
    );
    const onField = activatedEffectText(WHITE_BINDER, faceUpOnField("EMZ-1"))!;
    expect(onField).toMatch(/^If this card is Special Summoned: .* During your Main Phase: .*GY\. You can only use each effect of "Maliss White Binder" once per turn\.$/);
    expect(onField).not.toMatch(/banished:|monsters, including/);
  });
});

describe("activatedEffectText: Unchained", () => {
  it("Sharvara: the hand effect in the hand, the GY effect in the GY", () => {
    expect(activatedEffectText(SHARVARA, { zone: "H-2" })).toMatch(/^During the Main Phase, if this card is in your hand \(Quick Effect\): .*except Fiend monsters\. You can only use this effect of "Unchained Soul of Sharvara" once per turn\.$/);
    expect(activatedEffectText(SHARVARA, { zone: "GY" })).toBe(
      "If this card is sent to the GY: You can Set 1 \"Unchained\" Spell/Trap directly from your Deck. You can only use this effect of \"Unchained Soul of Sharvara\" once per turn.",
    );
  });
  it("Aruha: the summon-itself effect in the hand, the destroyed trigger in the GY", () => {
    expect(activatedEffectText(ARUHA, { zone: "H-1" })).toMatch(/^You can target 1 card you control; .*from your hand\. You can only use this effect/);
    expect(activatedEffectText(ARUHA, { zone: "GY" })).toMatch(/^If this card on the field is destroyed .* You can only use this effect/);
  });
});

describe("activatedEffectText: bullets and triggers", () => {
  it("● effects under \"each of the following effects\" are effects of their own", () => {
    const card = {
      id: 1, name: "Bullet Test", frameType: "effect",
      desc: "You can only use each of the following effects of \"Bullet Test\" once per turn.\r\n● If this card is in your hand: You can discard it; draw 1 card.\r\n● (Quick Effect): You can negate that effect.",
    };
    expect(activatedEffectText(card, { zone: "M-1", previousPosition: "faceup-attack" })).toBe(
      "(Quick Effect): You can negate that effect. You can only use this effect of \"Bullet Test\" once per turn.",
    );
  });
  it("\"When you do:\" stays with its effect; a Tributed trigger is a GY effect", () => {
    const curse = { id: 2, name: "Curse", frameType: "effect", desc: "If this card is destroyed by battle and sent to the GY: You can pay 500 LP; Special Summon it during the next Standby Phase. When you do: It gains 500 ATK. Once per turn: You can draw 1 card." };
    expect(activatedEffectText(curse, { zone: "GY" })).toMatch(/Standby Phase\. When you do: It gains 500 ATK\.$/);
    const spirit = { id: 3, name: "Spirit", frameType: "effect", desc: "Once per turn, during the End Phase: Return this card to the hand. If this card is Tributed: Target 1 Spirit monster in your GY; add it to your hand." };
    expect(activatedEffectText(spirit, { zone: "GY" })).toMatch(/^If this card is Tributed/);
    expect(activatedEffectText(spirit, { zone: "M-2", previousPosition: "faceup-attack" })).toMatch(/^Once per turn, during the End Phase: Return this card to the hand\.$/);
  });
});

describe("activatedEffectText: single effects unchanged", () => {
  it("Mulcharmy's hand effect is the whole card", () => {
    expect(activatedEffectText(FUWALOS, { zone: "H-3" })).toBe(collapse(FUWALOS.desc));
  });
  it("Mirror Force and Infinite Impermanence (Set or from the hand)", () => {
    expect(activatedEffectText(MIRROR_FORCE, setTrap)).toBe(MIRROR_FORCE.desc);
    expect(activatedEffectText(IMPERMANENCE, setTrap)).toBe(collapse(IMPERMANENCE.desc));
    expect(activatedEffectText(IMPERMANENCE, { originZone: "H-1", zone: "S-3", previousPosition: "faceup" })).toBe(collapse(IMPERMANENCE.desc));
  });
  it("no place known: the whole text", () => {
    expect(activatedEffectText(ALTERNATOR, {})).toBe(collapse(ALTERNATOR.desc));
  });
});

describe("activatedEffectText: hidden info", () => {
  it("nothing for a card the viewer can't see", () => {
    expect(activatedEffectText({ ...ALTERNATOR, id: HIDDEN_CARD_ID }, setTrap)).toBeUndefined();
    expect(activatedEffectText({ id: 5, name: "", desc: "x" }, setTrap)).toBeUndefined();
    expect(activatedEffectText(null, setTrap)).toBeUndefined();
  });
  it("only the card's own text: never another card's", () => {
    const t = activatedEffectText(ALTERNATOR, setTrap)!;
    expect(ALTERNATOR.desc.replace(/\s+/g, " ")).toContain(t);
  });
  it("Mulcharmy's ● effects each on a line of their own", () => {
    expect(activatedEffectText(FUWALOS, { zone: "H-3" })!.split("\n").map((l) => l.slice(0, 2))).toEqual(["If", "● ", "● "]);
  });
});
