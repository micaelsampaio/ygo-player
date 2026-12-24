/**
 * Assisted Mode: the option rows the panel lists for an engine query result
 * (Activate per copy location, Special Summon grouped by origin, Normal
 * Summon, Set, Change Position, Attack, Next Phase, the chain window's
 * responses and Pass). Pure — no three.js, no React.
 */
import type { YGODuel } from "../core/YGODuel";
import { phaseLabel } from "./duel-status";
import { passLabel, respondSectionTitle } from "./assist-respond";
import { extraDeckSummonKind, groupSpecialSummons } from "./menus/special-summon-groups";
import { CardRefData, PromptData, locationLabel, LOC_MZONE as LOC_M, LOC_SZONE as LOC_S } from "./assist-prompt";
import { isPendulumSummonOption, PENDULUM_SUMMON } from "../domain/pendulum";
import type { AssistQueryResult, BattleOptions } from "../domain/assist-query";

export type { IdleOptions, BattleOptions, AssistQueryResult } from "../domain/assist-query";

/** What an option row sends the engine with its command: a card ref ({ id | code, ctrl, loc, seq }), the next phase, or nothing. */
export type OptionData = Readonly<Record<string, number | string>>;

/** A command's data as it comes back from a duel event (a card menu's row) or an engine error: a plain object. */
export function isCommandData(data: unknown): data is Record<string, unknown> {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}

export interface OptionRow {
  key: string;
  label: string;
  commandType: string;
  data: OptionData;
  /** The card this option acts on, if any (absent for phase-transition rows). */
  code?: number;
  /** Where the card is ("Hand", "Field", "GY", …) — shown for Activate, where it's genuinely ambiguous. */
  where?: string;
  /** A Special Summon with a name of its own ("Pendulum Summon"). */
  summon?: string;
  /** How many copies collapse into this row. Activate rows carry the exact
   * engine ref of one copy (the server activates that copy), so they only
   * collapse copies in the same location, and never field copies. */
  count: number;
  /** The card's gold glow: every card row (a legal action the engine listed for this window); never the Pass / phase rows. */
  highlight: boolean;
  /** Activate rows' kind, for the panel's sections: "play" — Spell Speed 1, only on your own open
   * game state ("Activate"); "quick" — Spell Speed 2+ or a chain response ("Quick effects").
   * The glow is gold for both (item 53): the section's name says which. */
  tone?: Tone;
}


export type Tone = "play" | "quick" | "pick";
export const TONE_TITLE: Record<Tone, string> = {
  play: "Gold: this card has a legal action right now",
  quick: "Gold: this card has a legal action right now (a quick effect, Quick-Play, Trap or trigger: usable in response too)",
  pick: "Gold: a card to choose for the effect being resolved",
};

export interface Section {
  title: string;
  rows: OptionRow[];
}

const LOCATION_MZONE = LOC_M;
const LOCATION_SZONE = LOC_S;

function cardRows(
  duel: YGODuel, refs: CardRefData[], commandType: string, dataKey: string, activate = false, toneOf?: (index: number) => Tone,
  // exact: rows per copy location with its engine ref (Activate always is); tag: the row's small label.
  opts: { exact?: boolean; tag?: (code: number) => string | undefined } = {},
): OptionRow[] {
  const byKey = new Map<string, OptionRow>();
  const exact = activate || !!opts.exact;
  for (const [index, ref] of refs.entries()) {
    const tone = activate ? (toneOf?.(index) ?? "play") : undefined;
    const where = activate ? locationLabel(ref.loc) : opts.tag?.(ref.code);
    // Activate: the same code in hand vs GY (or two face-up copies on the
    // field) are different choices, so key on the exact location — plus the
    // zone for field cards — and send that copy's ref, not just its code.
    const onField = (ref.loc & (LOCATION_MZONE | LOCATION_SZONE)) !== 0;
    const key = exact
      ? `${commandType}:${ref.code}:${ref.ctrl}:${ref.loc}${onField ? `:${ref.seq}` : ""}`
      : `${commandType}:${ref.code}`;
    const existing = byKey.get(key);
    // Two effects of one card: the quicker one's glow.
    if (existing) { existing.count++; if (tone === "quick") existing.tone = "quick"; continue; }
    byKey.set(key, {
      key,
      label: duel.ygo.state.getCardData(ref.code)?.name ?? `#${ref.code}`,
      commandType,
      data: exact
        ? { [dataKey]: ref.code, ctrl: ref.ctrl, loc: ref.loc, seq: ref.seq }
        : { [dataKey]: ref.code },
      code: ref.code,
      where,
      count: 1,
      // Every card with a legal action glows (item 53): an activation, a summon, a set, an attack.
      highlight: true,
      tone,
    });
  }
  return [...byKey.values()];
}

/** "3 cards can be chained": how many of a chain window's rows activate something (not the pass row). */
export function chainableText(rows: readonly Pick<OptionRow, "commandType">[]): string | null {
  const n = rows.filter((r) => r.commandType !== "Pass").length;
  return n > 0 ? `${n} ${n === 1 ? "card" : "cards"} can be chained` : null;
}

/** The row Space takes: Continue / Don't respond, else the only option there is. */
export function spaceRow(sections: Section[]): OptionRow | null {
  const rows = sections.flatMap((s) => s.rows);
  return rows.find((r) => r.commandType === "Pass") ?? (rows.length === 1 ? rows[0] : null);
}

function phaseRow(label: string, phase: string): OptionRow {
  return { key: `phase:${phase}`, label, commandType: "Duel Phase", data: { phase }, count: 1, highlight: false };
}

/** The name of the card whose effect is on top of the chain (the one a response answers). */
export function chainTopName(duel: YGODuel, chain: CardRefData[] | undefined): string | undefined {
  const top = chain?.[chain.length - 1];
  return top ? duel.ygo.state.getCardData(top.code)?.name : undefined;
}

const RESPONDABLE_EVENTS: Record<string, string> = {
  "Normal Summon": "the Normal Summon of", "Tribute Summon": "the Tribute Summon of", "Special Summon": "the Special Summon of",
  "Fusion Summon": "the Fusion Summon of", "Synchro Summon": "the Synchro Summon of", "XYZ Summon": "the Xyz Summon of",
  "XYZ Overlay Summon": "the Xyz Summon of", "Link Summon": "the Link Summon of", "Flip Summon": "the Flip Summon of",
  "Attack": "the attack of", "Attack Directly": "the direct attack of",
};

/** What an open chain window answers when nothing is on the chain: the board's last summon or
 * attack ("the Normal Summon of Blazing Cartesia"); null when the engine says nothing happened. */
export function respondEventText(duel: YGODuel, responding: boolean | undefined): string | null {
  if (!responding) return null;
  const last = duel.ygo?.duelLog?.logs?.at(-1) as { type?: string; id?: number; reason?: string } | undefined;
  const what = last?.reason === PENDULUM_SUMMON ? "the Pendulum Summon of" : last?.type ? RESPONDABLE_EVENTS[last.type] : undefined;
  if (!what || last?.id === undefined) return null;
  const name = duel.ygo.state.getCardData(last.id)?.name;
  return name ? `${what} ${name}` : null;
}

const isPendulumRef = (duel: YGODuel, ref: CardRefData) => isPendulumSummonOption(ref, duel.ygo.state.getCardData(ref.code));

/** One row, whichever scale it is asked from: "Choose monsters", the answer the engine offered. */
function pendulumRows(duel: YGODuel, refs: CardRefData[]): OptionRow[] {
  return cardRows(duel, refs, "Special Summon", "id", false, undefined, { exact: true })
    .map((row) => ({ ...row, label: "Choose monsters", summon: PENDULUM_SUMMON, highlight: true }));
}

export function sectionsFor(duel: YGODuel, result: AssistQueryResult): Section[] {
  if (!result.available || result.pending === "prompt") return [];
  if (result.pending === "chain") {
    const rows = cardRows(duel, result.respond.activatable, "Activate", "id", true, () => "quick");
    const { chainLength } = result.respond;
    if (result.respond.canPass) {
      rows.push({ key: "pass", label: passLabel(chainLength), commandType: "Pass", data: {}, count: 1, highlight: false });
    }
    return [{ title: respondSectionTitle(chainLength, chainTopName(duel, result.respond.chain), result.respond.timing, respondEventText(duel, result.respond.responding), result.ygoPhase), rows }];
  }
  const nextPhaseSection: Section = {
    title: "Next Phase",
    rows: result.nextPhase ? [phaseRow(phaseLabel(result.nextPhase), result.nextPhase)] : [],
  };

  if (result.pending === "idle") {
    const { options } = result;
    // Split by Spell Speed: "Activate" (your open game state only) and "Quick effects" (Quick-Plays,
    // Traps, hand traps: usable in response too). Both glow gold; the section says which kind.
    const activate = cardRows(duel, options.activatable, "Activate", "id", true, (i) => ((options.activatableSpeed?.[i] ?? 1) >= 2 ? "quick" : "play"));
    return [
      { title: "Activate", rows: activate.filter((r) => r.tone !== "quick") },
      { title: "Quick effects", rows: activate.filter((r) => r.tone === "quick") },
      // The engine offers the Pendulum Summon on the left scale: it goes by its own name, not as that card's Special Summon.
      { title: PENDULUM_SUMMON, rows: pendulumRows(duel, options.spSummon.filter((r) => isPendulumRef(duel, r))) },
      // By origin (Extra Deck first), each row that exact copy; Extra Deck rows name their summon.
      ...groupSpecialSummons(options.spSummon.filter((r) => !isPendulumRef(duel, r))).map((g) => ({
        title: `Special Summon · ${g.label}`,
        rows: cardRows(duel, g.refs, "Special Summon", "id", false, undefined, {
          exact: true,
          tag: g.label === "Extra Deck" ? (code: number) => extraDeckSummonKind(duel.ygo.state.getCardData(code)?.type) : undefined,
        }),
      })),
      { title: "Normal Summon", rows: cardRows(duel, options.summonable, "Normal Summon", "id") },
      { title: "Set Monster", rows: cardRows(duel, options.mset, "Set Monster", "id") },
      { title: "Set Spell/Trap", rows: cardRows(duel, options.sset, "Set ST", "id") },
      { title: "Change Position", rows: cardRows(duel, options.reposition, "Change Card Position", "id") },
      nextPhaseSection,
    ].filter((s) => s.rows.length > 0);
  }

  const options = (result as { options: BattleOptions }).options;
  return [
    // The Battle Phase only allows Spell Speed 2+.
    { title: "Quick effects", rows: cardRows(duel, options.activatable, "Activate", "id", true, () => "quick") },
    // Per attacking copy (its zone): a card menu matches the row to the clicked monster by zone, and the
    // server holds the attack to that copy. A code-only row never matched a field card (item 25c:
    // "No moves for this card right now" on an attacker the engine listed).
    { title: "Attack", rows: cardRows(duel, options.attackable, "Attack", "attackingId", false, undefined, { exact: true }) },
    nextPhaseSection,
  ].filter((s) => s.rows.length > 0);
}
