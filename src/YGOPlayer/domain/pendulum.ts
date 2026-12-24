/**
 * Pendulum words: what the engine and the board call an activation (a scale placed in the
 * Pendulum Zone) and a Special Summon (a Pendulum Summon). Pure (no React / three).
 */
import { YGOGameUtils } from "ygo-core";
import type { FieldZone } from "ygo-core";

/** edopro's system string for "Activate it as a Pendulum Spell": the scale is only placed, no effect is used. */
const PLACE_SCALE_DESC = "1160";

export function isScaleDesc(desc: string | number | undefined | null): boolean {
  return desc !== undefined && desc !== null && String(desc) === PLACE_SCALE_DESC;
}

function zoneId(zone: string | undefined): string | undefined {
  if (!zone) return undefined;
  try {
    return YGOGameUtils.getZoneData(zone as FieldZone).zone;
  } catch {
    return undefined;
  }
}

const isPendulum = (card: { frameType?: string; type?: string } | null | undefined) =>
  !!card && (/pendulum/i.test(card.frameType ?? "") || /pendulum/i.test(card.type ?? ""));

/**
 * Whether an activation only places a Pendulum Monster as a scale. The engine says so; without its
 * word (a manual duel, an old replay), a Pendulum Monster played from the hand to a Spell/Trap Zone.
 */
export function placesScale(
  log: { zone?: string; originZone?: string; effect?: { desc?: string } } | null | undefined,
  card: { frameType?: string; type?: string } | null | undefined,
): boolean {
  if (!log) return false;
  if (log.effect?.desc !== undefined) return isScaleDesc(log.effect.desc);
  return isPendulum(card) && zoneId(log.originZone) === "H" && zoneId(log.zone) === "S";
}

const LOC_SZONE = 0x08;
/** The Pendulum Zones' engine sequences: the outer Spell/Trap Zones, or their own two in older rules. */
const LEFT_SCALE = [0, 6];
const RIGHT_SCALE = [4, 7];

/** Whether an engine Special Summon option is the Pendulum Summon: the engine offers it on the scale itself, in its zone. */
export function isPendulumSummonOption(ref: { loc: number; seq: number }, card: { frameType?: string; type?: string } | null | undefined): boolean {
  return (ref.loc & LOC_SZONE) !== 0 && (LEFT_SCALE.includes(ref.seq) || RIGHT_SCALE.includes(ref.seq)) && isPendulum(card);
}

/** The other scale's engine sequence (left ↔ right). */
export function otherScaleSeq(seq: number): number | null {
  const left = LEFT_SCALE.indexOf(seq);
  if (left !== -1) return RIGHT_SCALE[left];
  const right = RIGHT_SCALE.indexOf(seq);
  return right !== -1 ? LEFT_SCALE[right] : null;
}

/** What the log calls a scale placed in its zone with nothing chained to it. */
export const PLACED_SCALE = "Placed in the Pendulum Zone";

type ChainLog = { type: string; id?: number; chainLink?: number; zone?: string; originZone?: string; effect?: { desc?: string } };

/**
 * Whether the activation at `index` of the log only placed a scale, with nothing chained to it: the
 * rules open a window for it, but there is no effect to resolve and no chain a player would count.
 */
export function isLoneScale(
  logs: readonly { type: string }[],
  index: number,
  cardOf: (id: number) => { frameType?: string; type?: string } | null | undefined,
): boolean {
  const log = logs[index] as ChainLog | undefined;
  if (!log || log.type !== "Activate" || (log.chainLink ?? 1) !== 1 || log.id === undefined) return false;
  if (!placesScale(log, cardOf(log.id))) return false;
  for (let i = index + 1; i < logs.length; i++) {
    const next = logs[i] as ChainLog;
    if (next.type !== "Activate") continue;
    return (next.chainLink ?? 1) === 1;
  }
  return true;
}

/** Whether the chain on the board is only a scale being placed: its card gets no "1". */
export function chainIsLoneScale(
  chain: readonly { link: number; id: number }[] | undefined,
  logs: readonly { type: string }[] | undefined,
  cardOf: (id: number) => { frameType?: string; type?: string } | null | undefined,
): boolean {
  if (chain?.length !== 1 || !logs) return false;
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].type === "Activate") return (logs[i] as ChainLog).id === chain[0].id && isLoneScale(logs, i, cardOf);
  }
  return false;
}

/** The name MoveCardCommandData.reason carries for a card that came with a Pendulum Summon. */
export const PENDULUM_SUMMON = "Pendulum Summon";
