/**
 * The option an activation chose, arriving after its Activate (item 66 addendum): ygo-socket-server's
 * `duel:activation-option` { roomId, commandId, effect } says which "Activate 1 of these effects"
 * option the Activate with that commandId took, when the choice came after the board showed it (a
 * held "which effect?" prompt). Its Activate log gets the option, so the duel log row, the banner
 * and the card detail move from the heading alone to the chosen "●" line. Public information: the
 * server sends it only for an activation every player sees. Pure (no React / three).
 */
import type { YGODuelEvents } from "ygo-core";
import type { ActivationEffectInfo } from "./activated-effect";

export interface ActivationOption {
  commandId: number;
  effect: ActivationEffectInfo;
}

const DESC = /^\d{1,20}$/;
const text = (v: unknown) => (typeof v === "string" && v.length <= 500 ? v : undefined);

/** The event's fields, or null when it isn't a well-formed one (an option description is required). */
export function readActivationOption(data: unknown): ActivationOption | null {
  const d = data as { commandId?: unknown; effect?: Record<string, unknown> } | null | undefined;
  if (!d || typeof d.commandId !== "number" || !Number.isInteger(d.commandId)) return null;
  const e = d.effect;
  if (!e || typeof e !== "object" || typeof e.option !== "string" || !DESC.test(e.option)) return null;
  const effect: ActivationEffectInfo = { option: e.option };
  if (typeof e.desc === "string" && DESC.test(e.desc)) effect.desc = e.desc;
  const hint = text(e.hint);
  if (hint) effect.hint = hint;
  const optionHint = text(e.optionHint);
  if (optionHint) effect.optionHint = optionHint;
  return { commandId: d.commandId, effect };
}

type ActivateLog = YGODuelEvents.DuelLog & { id?: number; effect?: ActivationEffectInfo };

/**
 * The Activate log with that commandId, given the option (a new object in its place in `logs`), or
 * null: no such log, it has its option already, or the event names another effect than the log's.
 */
export function applyActivationOption(logs: YGODuelEvents.DuelLog[] | undefined, option: ActivationOption): ActivateLog | null {
  if (!logs) return null;
  const i = logs.findIndex((l) => l.type === "Activate" && l.commandId === option.commandId);
  if (i < 0) return null;
  const log = logs[i] as ActivateLog;
  if (log.effect?.option) return null;
  if (log.effect?.desc && option.effect.desc && log.effect.desc !== option.effect.desc) return null;
  const updated: ActivateLog = { ...log, effect: { ...log.effect, ...option.effect } };
  logs[i] = updated;
  return updated;
}
