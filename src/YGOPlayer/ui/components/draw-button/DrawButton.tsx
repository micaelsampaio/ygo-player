import { useEffect, useRef, useState } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import { drawDue, drawsByHand } from "../../../domain/manual-draw";
import "./style.css";

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

/** A second tap this soon after a draw is the same tap: the server's answer isn't on the board yet. */
const DRAW_AGAIN_MS = 1500;

/** One draw per press, however fast it is pressed. */
function useDrawOnce(duel: YGODuel, player: number | null): { drawing: boolean; draw(): void } {
  const [drawing, setDrawing] = useState(false);
  const sentRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timerRef.current), []);
  const draw = () => {
    if (player === null || sentRef.current) return;
    sentRef.current = true;
    setDrawing(true);
    timerRef.current = setTimeout(() => { sentRef.current = false; setDrawing(false); }, DRAW_AGAIN_MS);
    duel.gameActions.drawFromDeck({ player });
  };
  return { drawing, draw };
}

/**
 * Manual duels: the turn's draw as a plain button, in your own Draw Phase until you drew
 * (domain/manual-draw.ts). A click on the Deck opens the Deck (item 37), so without it Draw is only
 * in the Deck's menu, behind a right click or a long press. It steps aside for an open menu or
 * dialog (`boardTaken`).
 */
export function DrawButton({ duel, boardTaken = false }: { duel: YGODuel; boardTaken?: boolean }) {
  const player = drawDue(duel);
  const { drawing, draw } = useDrawOnce(duel, player);
  if (player === null || boardTaken) return null;
  return <button
    type="button"
    className="ygo-draw-button"
    data-testid="draw-button"
    disabled={drawing}
    onClick={(e) => { stop(e); draw(); }}
    onMouseDown={stop}
    onMouseUp={stop}
    onPointerDown={stop}
  >
    Draw
  </button>;
}

/** Draw at the top of an opened Deck of yours, in a manual duel; the Deck closes on it. */
export function DeckDrawButton({ duel, player, onDrawn }: { duel: YGODuel; player: number; onDrawn: () => void }) {
  if (!drawsByHand(duel, player)) return null;
  return <button
    type="button"
    className="ygo-deck-draw-button"
    disabled={duel.ygo.state.fields[player].mainDeck.length === 0}
    onClick={() => { duel.gameActions.drawFromDeck({ player }); onDrawn(); }}
  >
    Draw
  </button>;
}
