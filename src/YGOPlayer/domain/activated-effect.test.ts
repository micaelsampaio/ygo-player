import { describe, expect, it } from "vitest";
import { HIDDEN_CARD_ID } from "ygo-core";
import { activatedEffectRanges, activatedEffectText, effectClauses, sentences } from "./activated-effect";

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

// ── Item 66: the engine's description (and option) on the Activate ──────────
const desc = (code: number, n: number) => String(code * 2 ** 20 + n);
const MIND_SHUFFLE = {
  id: 24749710, name: "Mind Shuffle", frameType: "trap", race: "Continuous",
  desc: "During either player's turn: You can add 1 monster that mentions \"Ritual of Light and Darkness\" from your Deck to your hand, then discard 1 card. You can only use this effect of \"Mind Shuffle\" once per turn. When your opponent activates a card or effect: You can return 1 Level 7 or higher monster you control to the hand; Special Summon 1 monster with a different name from your hand that mentions \"Ritual of Light and Darkness\", ignoring its Summoning conditions. You cannot activate these effects of \"Mind Shuffle\" in the same Chain.",
};
const MARTEN = {
  id: 50546208, name: "Lunalight Yellow Marten", frameType: "effect", race: "Beast-Warrior",
  desc: "If this card is in your hand or GY: You can target 1 \"Lunalight\" card you control, except \"Lunalight Yellow Marten\"; return it to the hand, and if you do, Special Summon this card in Defense Position, but banish this card when it leaves the field. If this card is sent to the GY by a card effect: You can add 1 \"Lunalight\" Spell/Trap from your Deck to your hand. You can only use each effect of \"Lunalight Yellow Marten\" once per turn.",
};
const VIDOLIUM = {
  id: 70488851, name: "Vidolium the Unstable Power Patron of Unity", frameType: "effect_pendulum", race: "Fiend",
  desc: "[ Pendulum Effect ] \r\nYou can activate 1 of these effects;\r\n● Destroy this card, and if you do, Special Summon 1 \"Power Patron\" monster from your hand or GY.\r\n● Destroy this card, also for the rest of this turn, \"Power Patron\" monsters you control whose original Level is 12 gain 5000 ATK.\r\nYou can only use this effect of \"Vidolium the Unstable Power Patron of Unity\" once per turn.\r\n\r\n[ Monster Effect ] \r\nCannot be Normal Summoned/Set. Must be Special Summoned (from your Extra Deck or GY) by returning 3 monsters (1 Fusion, 1 Synchro, and 1 Xyz) from your face-up field and/or GY to the Extra Deck. Unaffected by monster effects, except \"Power Patron\" monsters. If this card is added to your Extra Deck face-up: You can add 1 \"Power Patron\" card from your Deck to your hand. You can only use this effect of \"Vidolium the Unstable Power Patron of Unity\" once per turn. If this card is Special Summoned: Banish (face-down) all cards in the GYs.",
};
const TTT = {
  id: 25311006, name: "Triple Tactics Talent", frameType: "spell", race: "Normal",
  desc: "If your opponent has activated a monster effect during your Main Phase this turn: Activate 1 of these effects;\r\n● Draw 2 cards.\r\n● Take control of 1 monster your opponent controls until the End Phase.\r\n● Look at your opponent's hand, and choose 1 card from it to shuffle into the Deck.\r\nYou can only activate 1 \"Triple Tactics Talent\" per turn.",
};
const GUIDANCE_ARMOR = {
  id: 3103067, name: "Attack Guidance Armor", frameType: "trap", race: "Normal",
  desc: "When a monster declares an attack: Activate 1 of these effects;\r\n● Destroy the attacking monster.\r\n● Target 1 monster on either field, except the attacking monster; change the attack target to it and perform damage calculation.\r\nYou can only activate 1 \"Attack Guidance Armor\" per turn.",
};
// effectStrings.json (BabelCDB str1..): what the socket sends as hint / optionHint.
const STR = {
  mindShuffle: ["Add 1 appropriate monster to your hand", "Special Summon 1 appropriate monster"],
  alternator: ["Add 1 Thunder monster with a different name from your Deck to your hand", "Add 1 \"Blitzclique\" Spell or \"Hideout in the Sky, Coulomb\" from your Deck to your hand"],
  sharvara: ["Special Summon this card", "Set 1 \"Unchained\" Spell/Trap from your Deck"],
  faimena: ["Fusion Summon 1 Dragon or Spellcaster Fusion Monster", "Set 1 \"Dracotail\" Spell/Trap from your Deck"],
  tb11: ["Special Summon 1 \"Maliss\" monster from your Deck", "Activate using \"Maliss <C> TB-11\""],
  vidolium: ["Special Summon (\"Vidolium the Unstable Power Patron of Unity\")", "Activate 1 of these effects", "Add 1 \"Power Patron\" card from your Deck to your hand", "Banish (face-down) all cards from the GYs", "Special Summon 1 \"Power Patron\" monster", "Your Level 12 \"Power Patron\" monsters gain 5000 ATK"],
  ttt: ["Activate 1 of these effects", "Draw 2 cards", "Take control of 1 monster your opponent controls", "Look at your opponent's hand"],
  armor: ["Destroy the attacking monster", "Change the attack target"],
};
const FAIMENA = {
  id: 1498449, name: "Dracotail Faimena", frameType: "effect", race: "Spellcaster",
  desc: "During the Main Phase (Quick Effect): You can discard this card; Fusion Summon 1 Dragon or Spellcaster Fusion Monster from your Extra Deck, using monsters from your hand or field. If this card is sent to the GY as material for a Fusion Summon: You can Set 1 \"Dracotail\" Spell/Trap from your Deck. You can only use each effect of \"Dracotail Faimena\" once per turn.",
};
const RAHU = {
  id: 32548318, name: "Rahu Dracotail", frameType: "spell", race: "Normal",
  desc: "Fusion Summon 1 \"Dracotail\" monster from your Extra Deck, using monsters from your hand, Deck, or field, also for the rest of this turn after this card resolves, you cannot Special Summon from the Extra Deck, except Fusion Monsters. You can only activate 1 \"Rahu Dracotail\" per turn.",
};
const named = (code: number, n: number, hint?: string, option?: [number, string?]) => ({
  desc: desc(code, n), ...(hint ? { hint } : {}),
  ...(option ? { option: desc(code, option[0]), ...(option[1] ? { optionHint: option[1] } : {}) } : {}),
});
const marked = (text: string, ranges: { start: number; end: number }[]) => ranges.map((r) => text.slice(r.start, r.end));

describe("item 66: the effect the engine named", () => {
  it("Mind Shuffle face-up: each of its two field effects (by its string, and by the ordinal without one)", () => {
    const on = faceUpOnField("S-2");
    const first = /^During either player's turn: You can add 1 monster .* You can only use this effect of "Mind Shuffle" once per turn\.$/;
    const second = /^When your opponent activates a card or effect: .*ignoring its Summoning conditions\. You cannot activate these effects of "Mind Shuffle" in the same Chain\.$/;
    expect(activatedEffectText(MIND_SHUFFLE, { ...on, effect: named(MIND_SHUFFLE.id, 0, STR.mindShuffle[0]) })).toMatch(first);
    expect(activatedEffectText(MIND_SHUFFLE, { ...on, effect: named(MIND_SHUFFLE.id, 1, STR.mindShuffle[1]) })).toMatch(second);
    expect(activatedEffectText(MIND_SHUFFLE, { ...on, effect: named(MIND_SHUFFLE.id, 0) })).toMatch(first);
    expect(activatedEffectText(MIND_SHUFFLE, { ...on, effect: named(MIND_SHUFFLE.id, 1) })).toMatch(second);
    // The detail underlines the same clause the banner shows.
    const r = activatedEffectRanges(MIND_SHUFFLE, { ...on, effect: named(MIND_SHUFFLE.id, 1, STR.mindShuffle[1]) });
    expect(marked(MIND_SHUFFLE.desc, r).join(" ")).toMatch(second);
    expect(marked(MIND_SHUFFLE.desc, r).join(" ")).not.toMatch(/During either player's turn/);
    // Today (no engine data): the place can't tell them apart, nothing underlined.
    expect(activatedEffectRanges(MIND_SHUFFLE, on)).toEqual([]);
  });
  it("Blitzclique - Alternator: the shuffle effect and the GY effect by their strings", () => {
    expect(activatedEffectText(ALTERNATOR, { ...faceUpOnField("S-2"), effect: named(ALTERNATOR.id, 0, STR.alternator[0]) })).toMatch(/^You can shuffle 1 other/);
    expect(activatedEffectText(ALTERNATOR, { zone: "GY", effect: named(ALTERNATOR.id, 1, STR.alternator[1]) })).toMatch(/^You can banish this card from your GY/);
  });
  it("Maliss TB-11 (a Normal Trap, no activated clause to name): its whole text, as today", () => {
    expect(activatedEffectText(MALISS_TB11, { ...setTrap, effect: named(MALISS_TB11.id, 0, STR.tb11[0]) })).toBe(collapse(MALISS_TB11.desc));
    expect(marked(MALISS_TB11.desc, activatedEffectRanges(MALISS_TB11, { ...setTrap, effect: named(MALISS_TB11.id, 0, STR.tb11[0]) }))).toEqual([MALISS_TB11.desc]);
  });
  it("Unchained Soul of Sharvara: the hand effect and the GY effect", () => {
    expect(activatedEffectText(SHARVARA, { zone: "H-2", effect: named(SHARVARA.id, 0, STR.sharvara[0]) })).toMatch(/^During the Main Phase, if this card is in your hand/);
    expect(activatedEffectText(SHARVARA, { zone: "GY", effect: named(SHARVARA.id, 1, STR.sharvara[1]) })).toMatch(/^If this card is sent to the GY: You can Set 1 "Unchained"/);
  });
  it("Lunalight Yellow Marten in the GY (the place can't tell): its two effects by the ordinal (no strings)", () => {
    expect(activatedEffectRanges(MARTEN, { zone: "GY" })).toEqual([]);
    expect(marked(MARTEN.desc, activatedEffectRanges(MARTEN, { zone: "GY", effect: named(MARTEN.id, 0) }))[0]).toMatch(/^If this card is in your hand or GY: .*leaves the field\.$/);
    expect(marked(MARTEN.desc, activatedEffectRanges(MARTEN, { zone: "GY", effect: named(MARTEN.id, 1) }))[0]).toMatch(/^If this card is sent to the GY by a card effect: .*to your hand\.$/);
  });
  it("Dracotail Faimena (hand / GY) and Rahu (a card activation, no description)", () => {
    expect(marked(FAIMENA.desc, activatedEffectRanges(FAIMENA, { zone: "H2-1", effect: named(FAIMENA.id, 0, STR.faimena[0]) }))[0]).toMatch(/^During the Main Phase \(Quick Effect\)/);
    expect(marked(FAIMENA.desc, activatedEffectRanges(FAIMENA, { zone: "GY2", effect: named(FAIMENA.id, 1, STR.faimena[1]) }))[0]).toMatch(/^If this card is sent to the GY as material/);
    expect(marked(RAHU.desc, activatedEffectRanges(RAHU, { zone: "S2-2", originZone: "H2-1", effect: { desc: "0" } }))).toEqual([RAHU.desc]);
  });
  it("never a wrong clause: a tie the ordinal doesn't break, another card's code, a system string -> the place, as today", () => {
    expect(activatedEffectRanges(MIND_SHUFFLE, { ...faceUpOnField("S-2"), effect: named(MIND_SHUFFLE.id, 5, "Monster hand") })).toEqual([]);
    expect(activatedEffectRanges(MIND_SHUFFLE, { ...faceUpOnField("S-2"), effect: named(12345, 1) })).toEqual([]);
    expect(activatedEffectRanges(MIND_SHUFFLE, { ...faceUpOnField("S-2"), effect: { desc: "1160" } })).toEqual([]);
  });
  it("hidden / face-down card: nothing, whatever the event says", () => {
    const effect = named(MIND_SHUFFLE.id, 0, STR.mindShuffle[0]);
    expect(activatedEffectText({ ...MIND_SHUFFLE, id: HIDDEN_CARD_ID, name: "" }, { ...setTrap, effect })).toBeUndefined();
    expect(activatedEffectRanges({ ...MIND_SHUFFLE, id: HIDDEN_CARD_ID }, { ...setTrap, effect })).toEqual([]);
  });
  it("an old event without effect: exactly today's pick", () => {
    for (const [card, place] of [[ALTERNATOR, faceUpOnField("S-2")], [SHARVARA, { zone: "GY" }], [MALISS_TB11, setTrap], [FUWALOS, { zone: "H-3" }]] as const) {
      expect(activatedEffectText(card, { ...place, effect: undefined })).toBe(activatedEffectText(card, place));
    }
  });
});

describe("item 66: \"Activate 1 of these effects\": only the chosen ● line", () => {
  const pzone = { zone: "S-1", previousPosition: "faceup" };
  const vid = (option?: [number, string?]) => ({ ...pzone, effect: named(VIDOLIUM.id, 1, STR.vidolium[1], option) });
  it("Vidolium's Pendulum Effect, option 1: the heading, that ● line and the once-per-turn line", () => {
    const text = activatedEffectText(VIDOLIUM, vid([4, STR.vidolium[4]]))!;
    expect(text).toBe("You can activate 1 of these effects;\n● Destroy this card, and if you do, Special Summon 1 \"Power Patron\" monster from your hand or GY. You can only use this effect of \"Vidolium the Unstable Power Patron of Unity\" once per turn.");
    const m = marked(VIDOLIUM.desc, activatedEffectRanges(VIDOLIUM, vid([4, STR.vidolium[4]]))).join("|");
    expect(m).toContain("Special Summon 1 \"Power Patron\" monster from your hand or GY.");
    expect(m).toContain("You can activate 1 of these effects;");
    expect(m).toContain("once per turn.");
    expect(m).not.toContain("5000 ATK");
  });
  it("Vidolium, option 2", () => {
    const m = marked(VIDOLIUM.desc, activatedEffectRanges(VIDOLIUM, vid([5, STR.vidolium[5]]))).join("|");
    expect(m).toContain("gain 5000 ATK.");
    expect(m).not.toContain("from your hand or GY");
    expect(activatedEffectText(VIDOLIUM, vid([5, STR.vidolium[5]]))).not.toContain("from your hand or GY");
  });
  it("Vidolium, the choice not known (no option, or an old event): the heading only, never both ● lines", () => {
    for (const place of [vid(), pzone]) {
      const m = marked(VIDOLIUM.desc, activatedEffectRanges(VIDOLIUM, place)).join("|");
      expect(m).toContain("You can activate 1 of these effects;");
      expect(m).not.toContain("●");
      expect(activatedEffectText(VIDOLIUM, place)).not.toContain("●");
    }
  });
  it("Triple Tactics Talent: each of its three options", () => {
    const play = { zone: "S-3", originZone: "H-1", previousPosition: "facedown" };
    const lines = ["Draw 2 cards.", "Take control of 1 monster", "Look at your opponent's hand"];
    lines.forEach((line, i) => {
      const place = { ...play, effect: named(TTT.id, 0, STR.ttt[0], [i + 1, STR.ttt[i + 1]]) };
      const text = activatedEffectText(TTT, place)!;
      expect(text).toContain(line);
      for (const other of lines.filter((l) => l !== line)) expect(text).not.toContain(other);
      const m = marked(TTT.desc, activatedEffectRanges(TTT, place)).join("|");
      expect(m).toContain("Activate 1 of these effects;");
      expect(m).toContain(line);
      expect(m).toContain("per turn.");
      for (const other of lines.filter((l) => l !== line)) expect(m).not.toContain(other);
    });
  });
  it("Attack Guidance Armor (a \"choose 1\" Normal Trap, its activation has no description): the option's line", () => {
    const place = { ...setTrap, effect: { desc: "0", option: desc(GUIDANCE_ARMOR.id, 1), optionHint: STR.armor[1] } };
    const text = activatedEffectText(GUIDANCE_ARMOR, place)!;
    expect(text).toContain("change the attack target");
    expect(text).not.toContain("Destroy the attacking monster");
    expect(activatedEffectText(GUIDANCE_ARMOR, { ...setTrap, effect: { desc: "0", option: desc(GUIDANCE_ARMOR.id, 0), optionHint: STR.armor[0] } })).toContain("Destroy the attacking monster.");
    expect(activatedEffectText(GUIDANCE_ARMOR, setTrap)).not.toContain("●");
  });
  it("Mulcharmy's \"apply these effects\" (both apply): its ● lines stay", () => {
    expect(activatedEffectText(FUWALOS, { zone: "H-3", effect: named(FUWALOS.id, 0) })).toBe(collapse(FUWALOS.desc));
  });
});
