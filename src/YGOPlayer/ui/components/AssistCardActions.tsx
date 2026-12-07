import { useEffect, useState } from "react";
import type { Card } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import type { AssistQueryResult } from "../../domain/assist-query";
import { cardActionRows, noMovesText, type CardActionRow } from "../assist-card-actions";

/**
 * Master Duel style: the engine's legal moves for this card, at the top of its card menu.
 * A click hands the move to the options panel ("assist-choose-row"), which sends it the same
 * way as its own rows (one path for errors, notices and the refresh after).
 */
export function AssistCardActions({ duel, card, zone }: { duel: YGODuel; card: Card; zone: string }) {
  const [options, setOptions] = useState<AssistQueryResult | null>(() => duel.assistController.options);
  useEffect(() => {
    const unsubscribe = duel.assistController.subscribe(setOptions);
    // Opened with nothing to go by (or the board moved on since): ask again, the menu fills in.
    void duel.assistController.refresh();
    return unsubscribe;
  }, [duel]);
  const rows = cardActionRows(duel, options, card.id, zone);

  const run = (row: CardActionRow) => {
    duel.events.dispatch("clear-ui-action");
    duel.events.dispatch("assist-choose-row", { key: row.key, commandType: row.commandType, data: row.data });
  };

  if (rows.length === 0) {
    const state = duel.ygo?.state;
    const text = noMovesText(options, {
      inFlight: duel.assistController.inFlight,
      boardPhase: state?.phase,
      localTurn: state?.turnPlayer === duel.perspective?.playerIndex,
      fieldMonster: /^(M|EMZ)2?-/.test(zone),
    });
    return <div className="ygo-card-menu-empty" role="status">{text}</div>;
  }
  return <>
    {rows.map((row) => (
      <button key={row.key} type="button" className="ygo-card-item ygo-card-item-engine" onClick={() => run(row)}>
        {row.label}
      </button>
    ))}
  </>;
}
