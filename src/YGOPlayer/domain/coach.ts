/**
 * Duel Coach (bot / solo engine duels only): the shapes the server answers with
 * (ygo-socket-server duel:assist:query's `coach`, duel:coach:preview, duel:coach:suggest)
 * and the pure helpers the UI draws them with. Types + functions only; shared by core/ and ui/.
 */

import type { CoachOppAnswers } from "../types";

/** An option exactly as duel:assist:choose would take it. */
export interface CoachAction {
  commandType: string;
  data: unknown;
}

/** "Players chose this": the learned choice model's share for one of the human's options. */
export interface CoachHint {
  action: CoachAction;
  /** 0..1 */
  share: number;
}

/** Engine check of a response option on the bot's turn: how many of its cards it denies (>0 only). */
export interface CoachResponse {
  action: CoachAction;
  denies: number;
  /** What passing gives them that chaining this stops, by the end of the chain (server coachResponses). */
  stops?: CoachStops;
  /** What it does for you against passing: your cards that end up on your field / in your GY, hand and LP change. */
  gains?: CoachGains;
  /** What the server says instead of numbers when they depend on a card you can't see. */
  unseen?: string;
}

export interface CoachGains { field: number[]; gy: number[]; hand: number; lp: number }

/**
 * Cards they'd add to their hand, get on the field (monsters / spells: by zone; older servers send
 * only `field`), take out of their Deck, if you pass.
 */
export interface CoachStops { hand: number; field: number; deck: number; monsters?: number; spells?: number }

/** The `coach` field of an assist query result (only sent with the coach on). */
export interface CoachHints {
  hints: CoachHint[];
  model: "replays";
  responses?: CoachResponse[];
}

export interface CoachPreviewOption {
  action: CoachAction;
  /** LP change once the option's chain resolves (negative = loss). */
  lp: { self: number; opp: number };
  /** Opponent cards that get a new activation / response window because of it. */
  opens: Array<{ code: number; name: string }>;
  note?: string;
  /** What it does on your side (cards out of your Deck, added to your hand, monsters summoned). */
  does?: { fromDeck: number; toHand: number; summons: number };
  /** Set when the rest depends on a card you can't see: the numbers are only what happens before it. */
  unseen?: string;
}

export type CoachPreview = { available: false } | { available: true; options: CoachPreviewOption[] };

export type CoachSuggestion =
  | { available: false; reason: string }
  | { available: true; steps: string[]; end: { interruptions: number; now: number }; ms: number };

/** Structural equality of two JSON-like values (key order doesn't matter). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((value, i) => deepEqual(value, other[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const otherKeys = Object.keys(bo).filter((k) => bo[k] !== undefined);
  return keys.length === otherKeys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqual(ao[k], bo[k]));
}

/**
 * Whether a server action (hint / preview option, `a`) is the panel row's (`b`): same command, and
 * every field the row sends equal in the server's. The server names the exact copy
 * (`{ id, ctrl, loc, seq }`, an effect's `desc` / `nth`); rows that group copies send only the code
 * (`{ id }`, `{ attackingId }`), so the server's extra fields don't count.
 */
export function sameAction(a: CoachAction, b: CoachAction): boolean {
  if (a.commandType !== b.commandType) return false;
  const row = b.data;
  if (!row || typeof row !== "object" || Array.isArray(row)) return deepEqual(a.data, row);
  const server = (a.data ?? {}) as Record<string, unknown>;
  if (typeof server !== "object") return false;
  return Object.entries(row as Record<string, unknown>).every(([k, v]) => v === undefined || deepEqual(server[k], v));
}

function isAction(value: unknown): value is CoachAction {
  return !!value && typeof value === "object" && typeof (value as { commandType?: unknown }).commandType === "string";
}

/** The query result's coach hints, or null when there are none / they're malformed. */
export function coachHintsOf(result: unknown): CoachHint[] | null {
  const coach = (result as { coach?: { hints?: unknown } } | null | undefined)?.coach;
  if (!coach || !Array.isArray(coach.hints)) return null;
  const hints = coach.hints.filter((h): h is CoachHint =>
    !!h && typeof h === "object" && isAction((h as CoachHint).action) && typeof (h as CoachHint).share === "number" && Number.isFinite((h as CoachHint).share));
  return hints.length ? hints : null;
}

/** The action exactly (deep-equal), when the server sent it as the row sends it. */
function exactly(a: CoachAction, b: CoachAction): boolean {
  return a.commandType === b.commandType && deepEqual(a.data, b.data);
}

/**
 * The row's hint. A row that groups copies (`{ id }`) or one attacker's several Attack options can
 * match several server hints: an exact match wins, otherwise their shares add up (it's one row).
 */
export function hintFor(hints: CoachHint[] | null | undefined, action: CoachAction): CoachHint | null {
  if (!hints?.length) return null;
  const exact = hints.find((h) => exactly(h.action, action));
  if (exact) return exact;
  const matches = hints.filter((h) => sameAction(h.action, action));
  if (matches.length <= 1) return matches[0] ?? null;
  return { action, share: Math.min(1, matches.reduce((total, h) => total + h.share, 0)) };
}

/** Same LP changes, same opened cards, same notes: one set of tags fits them all. */
function samePreview(a: CoachPreviewOption, b: CoachPreviewOption): boolean {
  const names = (o: CoachPreviewOption) => [...new Set(o.opens.map((c) => c.name))].sort();
  return a.lp.self === b.lp.self && a.lp.opp === b.lp.opp && (a.note ?? "") === (b.note ?? "") && (a.unseen ?? "") === (b.unseen ?? "") && deepEqual(names(a), names(b));
}

export function parsePreview(res: unknown): CoachPreview {
  const r = res as { available?: unknown; options?: unknown } | null | undefined;
  if (!r || r.available !== true || !Array.isArray(r.options)) return { available: false };
  const options = r.options.filter((o): o is CoachPreviewOption =>
    !!o && typeof o === "object" && isAction((o as CoachPreviewOption).action)).map((o) => ({
    action: o.action,
    lp: { self: Number(o.lp?.self) || 0, opp: Number(o.lp?.opp) || 0 },
    opens: Array.isArray(o.opens) ? o.opens.filter((c) => c && typeof c.name === "string") : [],
    ...(typeof o.note === "string" && o.note ? { note: o.note } : {}),
    ...(o.does && typeof o.does === "object"
      ? { does: { fromDeck: Number(o.does.fromDeck) || 0, toHand: Number(o.does.toHand) || 0, summons: Number(o.does.summons) || 0 } }
      : {}),
    ...(typeof o.unseen === "string" && o.unseen ? { unseen: o.unseen } : {}),
  }));
  return { available: true, options };
}

export function previewFor(preview: CoachPreview | null | undefined, action: CoachAction): CoachPreviewOption | null {
  if (!preview || !preview.available) return null;
  const exact = preview.options.find((o) => exactly(o.action, action));
  if (exact) return exact;
  const matches = preview.options.filter((o) => sameAction(o.action, action));
  // Several options behind one row (copies, attack targets): tags only when they all say the same.
  return matches.length && matches.every((o) => samePreview(o, matches[0])) ? matches[0] : null;
}

export function parseSuggestion(res: unknown): CoachSuggestion {
  const r = res as { available?: unknown; reason?: unknown; steps?: unknown; end?: { interruptions?: unknown; now?: unknown }; ms?: unknown } | null | undefined;
  if (r?.available === true && Array.isArray(r.steps)) {
    return {
      available: true,
      steps: r.steps.filter((s): s is string => typeof s === "string"),
      end: { interruptions: Number(r.end?.interruptions) || 0, now: Number(r.end?.now) || 0 },
      ms: Number(r.ms) || 0,
    };
  }
  return { available: false, reason: typeof r?.reason === "string" && r.reason ? r.reason : "No suggestion right now." };
}

const MINUS = "−";

/** What the share tags are, for a tooltip / footnote next to them. */
export const SHARE_SOURCE = "Estimated by a model trained on DuelingBook replays: how often players picked each option in spots like this one. Not a count of this exact board.";

/** True for a share tag (shareTag's text). */
export const isShareTag = (tag: string) => tag.endsWith("in similar replays");

/** "~62% pick this in similar replays" (the learned model's estimate, see SHARE_SOURCE) */
export function shareTag(share: number): string {
  return `~${Math.round(Math.max(0, Math.min(1, share)) * 100)}% pick this in similar replays`;
}

/** "−1850 LP" / "+500 LP" */
export function lpText(delta: number): string {
  const n = Math.round(delta);
  return `${n < 0 ? MINUS : "+"}${Math.abs(n)} LP`;
}

/** An interruption the opponent may hold, with the chance they do (CoachNow's live recount). */
export type HeldTrap = { name: string; chance: number };

/** LOC_MZONE / LOC_SZONE as ocgcore numbers them. */
const LOC_MZONE = 0x04;
const LOC_SZONE = 0x08;

/**
 * What each common interruption answers, roughly (the card text has the exact conditions): a card
 * out of the Deck (Ash Blossom), a search (Droll), a summon (the Mulcharmies, Maxx "C"), a big
 * combo (Nibiru), a monster effect on the field (Veiler, Impermanence, Ghost Mourner), any card's
 * effect on the field (Ghost Ogre).
 */
const ANSWERS: Array<{ name: RegExp; meets(d: NonNullable<CoachPreviewOption["does"]>, loc: number | undefined): boolean }> = [
  { name: /Ash Blossom|Ghost Belle/i, meets: (d) => d.fromDeck > 0 },
  { name: /Droll & Lock Bird/i, meets: (d) => d.fromDeck > 0 && d.toHand > 0 },
  { name: /Mulcharmy|Maxx "C"/i, meets: (d) => d.summons > 0 },
  { name: /Nibiru/i, meets: (d) => d.summons >= 5 },
  { name: /Effect Veiler|Infinite Impermanence|Ghost Mourner/i, meets: (_d, loc) => loc === LOC_MZONE },
  { name: /Ghost Ogre/i, meets: (_d, loc) => loc === LOC_MZONE || loc === LOC_SZONE },
];

/** "may meet Ash Blossom & Joyous Spring 28%": the likeliest two interruptions this option runs into. */
export function meetsTags(option: CoachPreviewOption, held: HeldTrap[] | null | undefined): string[] {
  if (!option.does || !held?.length) return [];
  const loc = (option.action.data as { loc?: unknown } | null)?.loc;
  const at = typeof loc === "number" ? loc : undefined;
  return held
    .filter((h) => h.chance >= 0.05 && ANSWERS.some((a) => a.name.test(h.name) && a.meets(option.does!, at)))
    .sort((a, b) => b.chance - a.chance)
    .slice(0, 2)
    .map((h) => `may meet ${h.name} ${Math.round(h.chance * 100)}%`);
}

/** The small tags on an options-panel row: the hint's share, then the preview's LP changes, what it opens, and the interruptions it may meet. */
export function coachTags(action: CoachAction, hints: CoachHint[] | null | undefined, preview: CoachPreview | null | undefined, held?: HeldTrap[] | null): string[] {
  const tags: string[] = [];
  const hint = hintFor(hints, action);
  if (hint) tags.push(shareTag(hint.share));
  const option = previewFor(preview, action);
  if (option) {
    if (option.lp.self) tags.push(`you ${lpText(option.lp.self)}`);
    if (option.lp.opp) tags.push(`them ${lpText(option.lp.opp)}`);
    const names = [...new Set(option.opens.map((c) => c.name))];
    if (names.length) tags.push(`opens ${names.join(", ")}`);
    if (option.note) tags.push(option.note);
    if (option.unseen) tags.push(option.unseen);
    tags.push(...meetsTags(option, held));
  }
  return tags;
}

/** The decision a preview belongs to: the same pending + options (coach hints aside). */
export function decisionKey(result: unknown): string | null {
  const r = result as { available?: boolean; pending?: string; options?: unknown; respond?: unknown; prompt?: unknown } | null | undefined;
  if (!r || !r.available) return null;
  try {
    return JSON.stringify([r.pending, r.options ?? r.respond ?? r.prompt ?? null]);
  } catch {
    return null;
  }
}

/** A preview is only offered for the human's own idle / battle decision. */
export function canPreview(result: unknown): boolean {
  const r = result as { available?: boolean; pending?: string; options?: { activatable?: unknown[]; attackable?: unknown[] } } | null | undefined;
  if (!r?.available || (r.pending !== "idle" && r.pending !== "battle")) return false;
  // The server previews Attack and Activate options only: with neither there's nothing to ask.
  return !!r.options?.activatable?.length || (r.pending === "battle" && !!r.options?.attackable?.length);
}

/** "52% of 1,234" / "no games yet" */
export function winRateText(record: { games: number; wins: number } | null | undefined): string {
  if (!record || !record.games) return "no games yet";
  return `${Math.round((record.wins / record.games) * 100)}% of ${record.games.toLocaleString("en-US")}`;
}

export function percent(share: number): string {
  return `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
}

/** "End board: 3 interruptions (now 1)" */
export function endBoardText(end: { interruptions: number; now: number }): string {
  return `End board: ${end.interruptions} interruption${end.interruptions === 1 ? "" : "s"} (now ${end.now})`;
}

/** The query result's response checks (chain windows on the bot's turn), or null. */
export function coachResponsesOf(result: unknown): CoachResponse[] | null {
  const responses = (result as { coach?: { responses?: unknown } } | null | undefined)?.coach?.responses;
  if (!Array.isArray(responses)) return null;
  // Each option the server reports changes something against passing (it stops their play, or does
  // something for you); an older server only sent the ones with denies > 0.
  // One whose numbers depend on a card you can't see comes with the words alone.
  const valid = responses.flatMap((r: Partial<CoachResponse> | null): CoachResponse[] => {
    if (!r || typeof r !== "object" || !isAction(r.action)) return [];
    if (typeof r.unseen === "string" && r.unseen) return [{ action: r.action, denies: 0, unseen: r.unseen }];
    return typeof r.denies === "number" && (r.denies > 0 || !!r.gains) ? [r as CoachResponse] : [];
  });
  return valid.length ? valid : null;
}

/** Whether two checks say the same about what they stop. */
export function sameCheck(a: CoachResponse, b: CoachResponse): boolean {
  return a.denies === b.denies && deepEqual(a.stops ?? null, b.stops ?? null) && (a.unseen ?? "") === (b.unseen ?? "");
}

/** The row's engine check: an exact match, else the matches when they all say the same. */
export function responseFor(responses: CoachResponse[] | null | undefined, action: CoachAction): CoachResponse | null {
  if (!responses?.length) return null;
  const exact = responses.find((r) => exactly(r.action, action));
  if (exact) return exact;
  const matches = responses.filter((r) => sameAction(r.action, action));
  return matches.length && matches.every((r) => sameCheck(r, matches[0])) ? matches[0] : null;
}

/** The row's denial count (responseFor's). */
export function deniesFor(responses: CoachResponse[] | null | undefined, action: CoachAction): number | null {
  return responseFor(responses, action)?.denies ?? null;
}

const cards = (n: number) => `${n} card${n === 1 ? "" : "s"}`;

/**
 * What chaining it stops, in plain words: "stops their search: 1 card from their Deck to their hand",
 * "stops 1 monster they'd bring to the field (a summon)", "stops 1 Spell/Trap they'd keep on the
 * field". Without the breakdown (an older server): the end count.
 */
export function stopsText(r: Pick<CoachResponse, "denies" | "stops"> | null | undefined): string | null {
  if (!r || !(r.denies > 0)) return null;
  const s = r.stops;
  if (!s) return `they end this chain with ${cards(r.denies)} fewer`;
  const parts: string[] = [];
  const searched = Math.min(s.hand, s.deck);
  if (searched > 0) parts.push(`their search: ${cards(searched)} from their Deck to their hand`);
  if (s.hand > searched) parts.push(`${cards(s.hand - searched)} they'd add to their hand`);
  const split = s.monsters !== undefined || s.spells !== undefined;
  const monsters = s.monsters ?? 0;
  const spells = s.spells ?? 0;
  if (split) {
    if (monsters > 0) parts.push(`${monsters} monster${monsters === 1 ? "" : "s"} they'd bring to the field (a summon)`);
    if (spells > 0) parts.push(`${spells} Spell/Trap${spells === 1 ? "" : "s"} they'd keep on the field`);
  } else if (s.field > 0) {
    parts.push(`${cards(s.field)} they'd get on the field`);
  }
  const deckLeft = s.deck - searched - (split ? monsters + spells : s.field);
  if (deckLeft > 0) parts.push(`${cards(deckLeft)} out of their Deck`);
  return parts.length ? `stops ${parts.join(", ")}` : `they end this chain with ${cards(r.denies)} fewer`;
}

/** "Kirin, Garunix" (names of your own cards; a repeated one once, "×2"). */
function namesList(codes: number[], nameOf: (code: number) => string | undefined): string {
  const counts = new Map<string, number>();
  for (const code of codes) { const n = nameOf(code) ?? "a card"; counts.set(n, (counts.get(n) ?? 0) + 1); }
  return [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(", ");
}

/**
 * What a response does for you, against passing, in words: "puts Fire King High Avatar Kirin on your
 * field, sends Sacred Fire King Garunix to your GY". Null when it changes nothing on your side.
 */
export function gainsText(g: CoachGains | null | undefined, nameOf: (code: number) => string | undefined): string | null {
  if (!g) return null;
  const parts: string[] = [];
  if (g.field.length) parts.push(`puts ${namesList(g.field, nameOf)} on your field`);
  if (g.gy.length) parts.push(`sends ${namesList(g.gy, nameOf)} to your GY`);
  if (g.hand > 0) parts.push(`+${cards(g.hand)} in your hand`);
  if (g.lp < 0) parts.push(`costs you ${-g.lp} LP`);
  else if (g.lp > 0) parts.push(`gains you ${g.lp} LP`);
  return parts.length ? parts.join(", ") : null;
}

/**
 * Where players usually use this card against their deck type (replays: the answers it gave most),
 * and whether their card on the chain now is that usual target.
 */
export function usualTargetTag(code: number | undefined, target: number, opp: CoachOppAnswers | null | undefined): string | null {
  if (code === undefined || !opp?.answers?.length) return null;
  const mine = opp.answers.filter((a) => a.answer.code === code && a.games > 0).sort((a, b) => b.games - a.games);
  if (!mine.length) return null;
  const card = mine[0].answer.name;
  if (mine[0].target.code === target) {
    return `vs ${opp.deckType}, this is where players usually use ${card} (${mine[0].games.toLocaleString("en-US")} games)`;
  }
  const usual = mine.slice(0, 2).map((a) => `${a.target.name} (${a.games.toLocaleString("en-US")} games)`).join(" or ");
  return `vs ${opp.deckType}, players usually use ${card} on ${usual}`;
}

type Record2 = { games: number; wins: number };
const rate = (r: Record2) => `${Math.round((r.wins / r.games) * 100)}%`;
const hasGames = (r: Record2 | null | undefined): r is Record2 => !!r && r.games > 0;

/**
 * The opponent's card on top of the chain, when it's theirs. The chain's `ctrl` is the engine's
 * player number, which isn't the board's when the bot goes first (the engine numbers by turn
 * order): "mine" is the engine number of the cards you can chain here; `me` (the board's index)
 * only when there are none to tell.
 */
export function opponentChainTop(result: unknown, me: number): { code: number; ctrl: number } | null {
  const r = result as { available?: boolean; pending?: string; respond?: { chain?: Array<{ code?: unknown; ctrl?: unknown }>; activatable?: Array<{ ctrl?: unknown }> } } | null | undefined;
  if (!r?.available || r.pending !== "chain") return null;
  const top = r.respond?.chain?.[r.respond.chain.length - 1];
  if (!top || typeof top.code !== "number" || typeof top.ctrl !== "number") return null;
  const own = r.respond?.activatable?.find((a) => typeof a?.ctrl === "number")?.ctrl;
  const mine = typeof own === "number" ? own : me;
  if (top.ctrl === mine) return null;
  return { code: top.code, ctrl: top.ctrl };
}

/**
 * Tags for one of the human's Activate rows (card `code`) answering the opponent's chain top `target`:
 * the replay stats (the bot deck's win rate in games where that happened, never "stops them"), then
 * the engine's denial count.
 */
export function responseTags(
  code: number | undefined,
  target: number,
  opp: CoachOppAnswers | null | undefined,
  check: number | Pick<CoachResponse, "denies" | "stops" | "gains" | "unseen"> | null,
  nameOf: (code: number) => string | undefined = () => undefined,
): string[] {
  const tags: string[] = [];
  if (code !== undefined && opp) {
    const answer = opp.answers?.find((a) => a.answer.code === code && a.target.code === target && a.games > 0);
    const choke = opp.chokePoints?.find((c) => c.code === target && c.games > 0);
    if (answer) {
      const clean = hasGames(opp.clean) ? ` · ${rate(opp.clean)} uninterrupted` : "";
      tags.push(`they won ${rate(answer)} when ${answer.answer.name} answered ${answer.target.name} (${answer.games.toLocaleString("en-US")} games)${clean}`);
    } else if (choke) {
      tags.push(`${choke.name} is their choke point: ${rate(choke)} when answered`);
    }
  }
  const usual = usualTargetTag(code, target, opp);
  if (usual) tags.push(usual);
  // The consequence, against passing: what it does for you, then what it stops for them.
  const r = typeof check === "number" ? { denies: check } : check;
  if (r && "unseen" in r && r.unseen) return [...tags, r.unseen];
  const mine = gainsText(r && "gains" in r ? r.gains : null, nameOf);
  if (mine) tags.push(mine);
  const stops = stopsText(r);
  if (stops) tags.push(stops);
  else if (r && "gains" in r && r.gains) tags.push("doesn't stop their play");
  return tags;
}

/** The coach's pick for a card choice inside an effect (the assist query's coach.pick). */
export interface CoachPick {
  indices: number[];
  source: "line" | "coach";
}

/** The query result's coach pick, or null. */
export function coachPickOf(result: unknown): CoachPick | null {
  const pick = (result as { coach?: { pick?: { indices?: unknown; source?: unknown } } } | null | undefined)?.coach?.pick;
  if (!pick || !Array.isArray(pick.indices) || (pick.source !== "line" && pick.source !== "coach")) return null;
  const indices = pick.indices.filter((i): i is number => typeof i === "number" && i >= 0);
  return indices.length ? { indices, source: pick.source } : null;
}

/** The tag for a card the pick includes (any of `indices`, a group of copies), or undefined. */
export function pickTag(pick: CoachPick | null | undefined, indices: number[]): string | undefined {
  if (!pick || !indices.some((i) => pick.indices.includes(i))) return undefined;
  return pick.source === "line" ? "in the suggested line" : "coach pick";
}
