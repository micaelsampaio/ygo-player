import { memo } from "react"
import { YGODuelEvents } from "ygo-core"
import { DuelLogContainer, DuelLogRow } from "./duel-log-components"

export const DuelTurnLogRow = memo(function SimpleLogRowComponent({ log }: { log: YGODuelEvents.DuelTurn }) {
  return <DuelLogRow log={log} className="ygo-duel-log-turn">
    <DuelLogContainer>
      <div className="ygo-text-sm ygo-text-bold">
        Turn {log.turn}
      </div>
    </DuelLogContainer>
  </DuelLogRow>
})