/**
 * The text of the effect an activation used, out of the card's whole text (item 54): the
 * activation banner and the duel log's activation rows show just that clause, not the card's
 * first lines. Item 66: a server duel's Activate carries what the engine said (`effect`: the
 * effect's description id and its database string, and the option an "Activate 1 of these
 * effects" chose), matched to a clause by its words, else by the description's ordinal. Without
 * it (old events, an effect the engine didn't name) the effect is told from where the card was
 * activated: a monster's effect in the hand is its hand effect, a card in the GY its GY effect, a
 * Set Trap flipped its card activation, and so on. Of a "1 of these effects" clause only the
 * chosen "●" line is used; when the choice isn't known, none of its "●" lines.
 *
 * The card text (TCG wording, no "(1)" numbers) is cut into effects by sentence: a sentence with
 * a ":" or ";" (outside quotes and brackets) starts an activated effect, the sentences after it
 * belong to it until the next one, "●" lines belong to the sentence above, and the "You can only
 * use each (of the following) effect(s) … once per turn" sentence goes with every effect it covers.
 * When the place doesn't tell the effects apart, or the cut finds nothing, the whole text is used.
 * Pure (no React / three).
 */
import { HIDDEN_CARD_ID, YGOGameUtils } from "ygo-core";
import type { CardPosition, FieldZone } from "ygo-core";

/** The card fields read (a ygo-core Card / CardData). */
export interface EffectCard {
  id?: number;
  name?: string;
  desc?: string;
  frameType?: string;
  /** A Spell/Trap's kind: "Normal", "Continuous", "Quick-Play", "Field", "Equip", "Counter", "Ritual". */
  race?: string;
}

/**
 * What the rules engine said of the activation (ygo-core ActivatedEffectData, item 66): `desc` is
 * ocgcore's effect description (decimal: the card's code << 20 plus the index of its database
 * string), `hint` that string; `option` / `optionHint` the same for the option it chose.
 */
export interface ActivationEffectInfo {
  desc?: string;
  hint?: string;
  option?: string;
  optionHint?: string;
}

/** Where and how the card was activated (an Activate log's fields). */
export interface ActivationPlace {
  zone?: FieldZone | string;
  originZone?: FieldZone | string;
  previousPosition?: CardPosition | string;
  effect?: ActivationEffectInfo;
}

type Place = "H" | "GY" | "B" | "F";

interface Clause {
  text: string;
  /** Its sentences as they are in the card text (the text is them joined). */
  parts: string[];
  activated: boolean;
  /** Where the effect is used from, by its wording; empty = on the field. */
  from: Place[];
  /** Its "You can only use each … once per turn" sentence (shared with other effects). */
  shared?: string;
}

/** Whitespace collapsed, each "●" line on a line of its own (the text is shown pre-line). */
export const effectDisplayText = (s: string) => s.replace(/\s+/g, " ").trim().replace(/ ?● ?/g, "\n● ");
const collapse = effectDisplayText;
const BULLET = /^[●•]\s*/;

/** Whether the text has one of `chars` outside quotes and brackets. */
function topLevelHas(text: string, chars: string): boolean {
  let quote = false;
  let depth = 0;
  for (const ch of text) {
    if (ch === '"') quote = !quote;
    else if (!quote && (ch === "(" || ch === "[")) depth++;
    else if (!quote && (ch === ")" || ch === "]")) depth = Math.max(0, depth - 1);
    else if (!quote && depth === 0 && chars.includes(ch)) return true;
  }
  return false;
}

/** The text's sentences, cut at full stops outside quotes and brackets; a "●" line is one unit, its bullet kept. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (BULLET.test(line)) {
      out.push(line);
      continue;
    }
    let quote = false;
    let depth = 0;
    let start = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') quote = !quote;
      else if (!quote && (ch === "(" || ch === "[")) depth++;
      else if (!quote && (ch === ")" || ch === "]")) depth = Math.max(0, depth - 1);
      else if (ch === "." && !quote && depth === 0 && (i === line.length - 1 || /\s/.test(line[i + 1]))) {
        const s = line.slice(start, i + 1).trim();
        if (s) out.push(s);
        start = i + 1;
      }
    }
    const rest = line.slice(start).trim();
    if (rest) out.push(rest);
  }
  return out;
}

const ONLY_RULE = /^You can only (use|activate|apply|Special Summon)\b/i;
const SHARED_RULE = /^You can only use each (of the following effects|effect|of (these|its) effects)\b/i;
const FOLLOWING_RULE = /^You can only use each of the following effects\b/i;

/** Where an effect is used from, by its wording (mostly its condition and cost: before the ";"). */
function placesOf(text: string): Place[] {
  const head = text.split(";")[0];
  const from: Place[] = [];
  if (/\bthis card (is )?in your hand\b|\bthis card is in your hand or (GY|Graveyard)\b|\bdiscard this card\b|\breveal this card\b|\bthis card from your hand\b|\bSpecial Summon this card from your hand\b/i.test(text)) from.push("H");
  if (/\bthis card is banished\b|\bthis banished card\b/i.test(head)) from.push("B");
  if (/\bthis card (is )?in (your|the|your hand or) (GY|Graveyard)\b|\bthis card from (your|the) (GY|Graveyard)\b|\bthis card is (sent|destroyed and sent) to the (GY|Graveyard)\b|\bthis card (on the field )?is destroyed\b|\bthis card is (detached|used as|Tributed)\b|\bthis card leaves the field\b/i.test(head)) from.push("GY");
  return from;
}

/** The card's text cut into its effects (and its continuous / summon-rule sentences). */
export function effectClauses(text: string): Clause[] {
  const clauses: Clause[] = [];
  let following: string | undefined;
  const addEffect = (s: string) => clauses.push({ text: s, parts: [s], activated: true, from: placesOf(s), shared: following });
  const extend = (c: Clause, s: string) => {
    c.text += ` ${s}`;
    c.parts.push(s);
  };
  const plain = (s: string) => clauses.push({ text: s, parts: [s], activated: false, from: [] });
  for (const s of sentences(text)) {
    const last = clauses[clauses.length - 1];
    if (BULLET.test(s)) {
      // A bullet under "each of the following effects" that is itself an effect; else part of the sentence above.
      const body = s.replace(BULLET, "");
      if (following && topLevelHas(body, ":;")) addEffect(body);
      else if (last) extend(last, s);
      else plain(s);
      continue;
    }
    if (ONLY_RULE.test(s)) {
      if (FOLLOWING_RULE.test(s)) following = s;
      else if (SHARED_RULE.test(s)) {
        for (const c of clauses) if (c.activated && !c.shared) c.shared = s;
      } else if (last) extend(last, s);
      else plain(s);
      continue;
    }
    if (/^(When|If|Once) you do\b/i.test(s) && last) extend(last, s);
    else if (topLevelHas(s, ":;")) addEffect(s);
    else if (last?.activated) extend(last, s);
    else plain(s);
  }
  return clauses;
}

function placeOfZone(zone: string | undefined): Place | undefined {
  if (!zone) return undefined;
  let id: string;
  try {
    id = YGOGameUtils.getZoneData(zone as FieldZone).zone;
  } catch {
    return undefined;
  }
  if (id === "H") return "H";
  if (id === "GY") return "GY";
  if (id === "B") return "B";
  if (id === "M" || id === "EMZ" || id === "S" || id === "F") return "F";
  return undefined;
}

const EXTRA_DECK = /^(fusion|synchro|xyz|link)/;
const LASTING = /^(Continuous|Field)$/i;

/** A pendulum card's text: its Pendulum Effect in the Pendulum Zone, else its monster text. */
function pendulumPart(desc: string, inSpellZone: boolean): string {
  const m = desc.match(/\[\s*Pendulum Effect\s*\]([\s\S]*?)\[\s*(Monster Effect|Flavor Text)\s*\]([\s\S]*)/i);
  if (!m) return desc;
  return inSpellZone ? m[1] : m[3];
}

/** The once-per-turn sentence for the chosen effect(s): "each of the following" reads "this" for one. */
function sharedRule(rule: string, count: number): string {
  if (count !== 1) return rule.replace(/each of the following effects/i, "each of these effects");
  return rule.replace(/each (of the following effects|effect|of (these|its) effects)/i, "this effect");
}

interface Pick {
  /** The card's text (collapsed). */
  full: string;
  /** The part of the text the effects were cut from (the Pendulum or monster part, no materials line). */
  text: string;
  clauses: Clause[];
  /** The activated effect('s clauses); empty or all of them = the place didn't single it out. */
  chosen: Clause[];
  /** Of a chosen "1 of these effects" clause, the sentences used (its others, the "●" lines not chosen, left out). */
  partsOf: Map<Clause, string[]>;
  /** A Spell/Trap's card activation (not an effect of a face-up one). */
  cardActivation: boolean;
  /** The engine named the effect (item 66): the pick is that effect, never "the whole text". */
  named: boolean;
}

// ── The engine's description (item 66) ──────────────────────────────────────

const STRING_STEP = 1 << 20;

/** The card code and database string index a description names; undefined for a system string or none. */
export function decodeEffectDesc(desc: string | undefined): { code: number; index: number } | undefined {
  if (!desc || !/^\d+$/.test(desc)) return undefined;
  const value = Number(desc);
  if (!Number.isSafeInteger(value)) return undefined;
  const code = Math.floor(value / STRING_STEP);
  if (code === 0) return undefined;
  return { code, index: value % STRING_STEP };
}

const STOP = new Set(
  "a an the of to from in on at by for with and or but if then this that these those it its your you their they them can 1 one is are be as any all".split(" "),
);

/** A text's content words, lowercase, possessives and plurals dropped. */
function words(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9']+/)) {
    let w = raw.replace(/'s?$/, "").replace(/'/g, "");
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    if (w && !STOP.has(w)) out.add(w);
  }
  return out;
}

/**
 * Indices of the texts that share the most of `hint`'s words: one index when it is a clear
 * winner (at least half of the hint's words, and a quarter more than any other), else the tied
 * best ones (empty when none shares half).
 */
function bestByWords(hint: string, texts: string[]): number[] {
  const want = words(hint);
  if (want.size === 0) return [];
  const scores = texts.map((t) => {
    const have = words(t);
    let n = 0;
    for (const w of want) if (have.has(w)) n++;
    return n / want.size;
  });
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const best = scores[order[0]] ?? 0;
  if (best < 0.5) return [];
  const close = order.filter((i) => best - scores[i] < 0.24);
  return close;
}

/**
 * The clause the engine's description names, among the activated ones: its database string matched
 * by words, else (no string, or a tie the ordinal breaks) the string's index as the ordinal of the
 * card's activated effects. Undefined when neither tells.
 */
function namedClause(card: EffectCard, activated: Clause[], effect: ActivationEffectInfo | undefined): Clause | undefined {
  const decoded = decodeEffectDesc(effect?.desc);
  if (!decoded || activated.length === 0) return undefined;
  const ordinal = decoded.code === card.id && decoded.index < activated.length ? decoded.index : -1;
  if (effect?.hint) {
    const best = bestByWords(effect.hint, activated.map((c) => c.text));
    if (best.length === 1) return activated[best[0]];
    if (best.length > 1) return best.includes(ordinal) ? activated[ordinal] : undefined;
  }
  return ordinal >= 0 ? activated[ordinal] : undefined;
}

/** "Activate 1 of these effects;" / "apply 1 of the following" / "choose 1:" heading a clause's "●" lines. */
const CHOOSE_ONE = /\b(activate|apply|use|choose) (1|one) of (these|the following)( effects)?\b|\bchoose (1|one)\s*[;:.]?\s*$/i;

/**
 * The sentences of a "1 of these effects" clause that the activation used: its heading, the "●"
 * line the option names (`optionHint` by words) and its other sentences (the once-per-turn rule).
 * No option known: none of its "●" lines. Undefined for any other clause (all of it).
 */
function chosenParts(clause: Clause, effect: ActivationEffectInfo | undefined): string[] | undefined {
  const bullets = clause.parts.filter((p) => BULLET.test(p));
  if (bullets.length < 2 || !CHOOSE_ONE.test(clause.parts[0] ?? "")) return undefined;
  let pick: string | undefined;
  if (effect?.optionHint && effect.option) {
    const best = bestByWords(effect.optionHint, bullets.map((b) => b.replace(BULLET, "")));
    if (best.length === 1) pick = bullets[best[0]];
  }
  return clause.parts.filter((p) => !BULLET.test(p) || p === pick);
}

/** The card's effects and the one(s) its activation at `place` used. Undefined for a hidden card. */
function pickEffect(card: EffectCard | null | undefined, place: ActivationPlace): Pick | "whole" | undefined {
  if (!card || !card.id || card.id === HIDDEN_CARD_ID || !card.name?.trim()) return undefined;
  const full = card.desc ? collapse(card.desc) : "";
  if (!full) return undefined;
  const frame = card.frameType ?? "";
  // A Normal Monster (flavor text) or a Token: nothing to pick from.
  if (frame === "normal" || frame === "token") return "whole";
  const at = placeOfZone(place.zone);
  const zoneId = (() => {
    try { return place.zone ? YGOGameUtils.getZoneData(place.zone as FieldZone).zone : undefined; } catch { return undefined; }
  })();

  let text = card.desc!;
  if (frame.includes("pendulum")) text = pendulumPart(text, zoneId === "S");
  if (EXTRA_DECK.test(frame)) {
    // The first line is the materials (or the summoning rule), not an effect.
    const lines = text.split(/\r?\n/);
    if (lines.length > 1 && !topLevelHas(lines[0], ":;")) text = lines.slice(1).join("\n");
  }
  const clauses = effectClauses(text);
  const activated = clauses.filter((c) => c.activated);

  const spellTrap = frame.startsWith("spell") || frame.startsWith("trap");
  const fromHand = placeOfZone(place.originZone) === "H";
  let cardActivation = spellTrap && at === "F" && (fromHand || place.previousPosition !== "faceup");

  let chosen: Clause[];
  const named = namedClause(card, activated, place.effect);
  if (named) {
    // The engine's word: that effect (a Spell/Trap's activation that is one of its effects too).
    chosen = [named];
    cardActivation = false;
  } else if (cardActivation) {
    if (LASTING.test(card.race ?? "")) {
      // A Continuous / Field / Equip card's activation: its "when this card is activated" effect, else what it does while face-up.
      const onActivation = activated.filter((c) => /\bWhen (this card is|you) activate(d)?\b|\bWhen this card is activated\b/i.test(c.text));
      chosen = onActivation.length ? onActivation : clauses.filter((c) => !c.activated);
    } else {
      // A Normal / Quick-Play / Counter card: all of it but what it does from the GY or banished.
      chosen = clauses.filter((c) => !c.activated || !c.from.some((p) => p === "GY" || p === "B"));
    }
  } else if (at && activated.length > 0) {
    chosen = activated.filter((c) => (c.from.length ? c.from.includes(at) : at === "F"));
  } else {
    chosen = [];
  }
  // A "1 of these effects" clause: only the chosen "●" line (none when the choice isn't known).
  const partsOf = new Map<Clause, string[]>();
  if (chosen.length) {
    for (const c of chosen) {
      const parts = chosenParts(c, place.effect);
      if (parts) partsOf.set(c, parts);
    }
  }
  return { full, text, clauses, chosen, partsOf, cardActivation, named: !!named };
}

/** Whether the pick singles nothing out: no clause, or every clause of the text with nothing left out. */
function picksAll(pick: Pick): boolean {
  return pick.chosen.length === pick.clauses.length && pick.partsOf.size === 0 && !pick.named;
}

/**
 * The activated effect's text (whitespace collapsed), or the card's whole text when the place
 * doesn't single it out. Undefined for a card the viewer can't see (hidden-info id 0, no data).
 */
export function activatedEffectText(card: EffectCard | null | undefined, place: ActivationPlace = {}): string | undefined {
  const pick = pickEffect(card, place);
  if (!pick) return undefined;
  if (pick === "whole") return collapse(card!.desc!);
  const { full, text, chosen, partsOf } = pick;
  if (chosen.length === 0 || picksAll(pick)) {
    return text === card!.desc ? full : collapse(text);
  }
  const rules = [...new Set(chosen.map((c) => c.shared).filter((r): r is string => !!r))];
  const count = chosen.filter((c) => c.activated).length;
  const body = chosen.map((c) => (partsOf.get(c) ?? c.parts).join(" "));
  return collapse([...body, ...rules.map((r) => sharedRule(r, count))].join(" "));
}

/** A [start, end) span of a card's text (its `desc` as the card data has it). */
export interface TextRange {
  start: number;
  end: number;
}

/**
 * Where the activated effect is in the card's text (item 59: the card detail opened from the
 * activation banner or a duel log row underlines it). The same pick as activatedEffectText, as
 * spans of `card.desc`, adjacent sentences merged. Empty when the place doesn't single the effect
 * out (several effects, the whole text as a fallback) or for a hidden card: then nothing is
 * underlined. A card with one effect, or a Normal / Quick-Play Spell/Trap's card activation that
 * is all of its text, is underlined whole. Of a "1 of these effects" clause, the "●" line not
 * chosen is never underlined.
 */
export function activatedEffectRanges(card: EffectCard | null | undefined, place: ActivationPlace = {}): TextRange[] {
  const pick = pickEffect(card, place);
  if (!pick || pick === "whole") return [];
  const { clauses, chosen, cardActivation, partsOf } = pick;
  if (chosen.length === 0) return [];
  if (picksAll(pick)) {
    const wholeIsTheEffect = clauses.length === 1 || (cardActivation && !LASTING.test(card!.race ?? ""));
    if (!wholeIsTheEffect) return [];
  }
  const desc = card!.desc!;
  // Each sentence is a verbatim piece of the text, in order: found one after the other.
  let cursor = pick.text === desc ? 0 : Math.max(0, desc.indexOf(pick.text.split(/\r?\n/)[0]));
  const ranges: TextRange[] = [];
  const picked = new Set(chosen);
  for (const clause of clauses) {
    const used = partsOf.get(clause);
    for (const part of clause.parts) {
      const at = desc.indexOf(part, cursor);
      if (at < 0) continue;
      cursor = at + part.length;
      if (!picked.has(clause) || (used && !used.includes(part))) continue;
      const last = ranges[ranges.length - 1];
      if (last && /^\s*$/.test(desc.slice(last.end, at))) last.end = cursor;
      else ranges.push({ start: at, end: cursor });
    }
  }
  return ranges;
}

/** One line of a card's text cut at the highlight's edges (`offset` = the line's start in the text). */
export function splitLineByRanges(line: string, offset: number, ranges: TextRange[]): { text: string; marked: boolean }[] {
  const out: { text: string; marked: boolean }[] = [];
  let i = 0;
  for (const r of ranges) {
    const s = Math.max(r.start - offset, 0);
    const e = Math.min(r.end - offset, line.length);
    if (e <= s || e <= i) continue;
    if (s > i) out.push({ text: line.slice(i, s), marked: false });
    out.push({ text: line.slice(Math.max(s, i), e), marked: true });
    i = e;
  }
  if (i < line.length || out.length === 0) out.push({ text: line.slice(i), marked: false });
  return out;
}
