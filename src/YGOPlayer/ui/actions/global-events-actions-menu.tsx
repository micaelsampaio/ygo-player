import * as THREE from "three";
import { useAnchoredMenu } from "../components/use-anchored-menu";
import { useCallback, useRef, useState } from "react";
import { YGODuel } from "../../core/YGODuel";
import { CardMenu } from "../components/CardMenu";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ActionUiMenu } from "../../actions/ActionUiMenu";
import { YGOGameUtils } from "ygo-core";
import { playsBothSides } from "../../domain/plays-both-sides";

export function GlobalEventsActionsMenu({
  duel,
  transform,
}: {
  duel: YGODuel;
  transform: THREE.Mesh;
}) {
  const menuRef = useRef<HTMLDivElement>();
  const player = duel.serverActions.getActivePlayer();
  const field = duel.ygo.state.fields[player];
  const [pendingConfirm, setPendingConfirm] = useState<"destroy-all" | "admit-defeat" | "random-hand" | "random-handrip" | null>(null);
  // Alone you test hands; against someone these cost you your hand (or a card), so they ask first.
  const solo = playsBothSides(duel);
  const cancelConfirm = useCallback(() => setPendingConfirm(null), []);

  const destroyAllCards = useCallback(() => {
    duel.gameActions.destroyAllCards({ zone: "all" });
  }, []);

  const newRandomPlayerHand = useCallback(() => {
    duel.gameActions.swapPlayerHand({ player });
  }, [player]);


  const shuffleHand = useCallback(() => {
    duel.gameActions.shuffleHand({ player });
  }, [player]);

  const showHand = useCallback(() => {
    duel.gameActions.showHand({ player });
  }, [player]);

  const newNote = useCallback(() => {
    const action = new ActionUiMenu(duel, {
      eventType: "duel-notes-form-menu",
      eventData: { duel }
    });
    duel.actionManager.clearAction();
    duel.actionManager.setAction(action);
  }, [])

  const ripCardFromHandRandom = useCallback(() => {
    const hand = duel.ygo.getField(player).hand;

    if (hand.length === 0) return;

    const cardIndex = Math.floor(Math.random() * hand.length);

    duel.gameActions.sendToGy({
      player,
      card: hand[cardIndex],
      originZone: YGOGameUtils.createZone("H", player, cardIndex + 1)
    });
  }, [player]);

  const diceRoll = useCallback(() => {

    duel.gameActions.diceRoll({ player });
  }, [])

  const admitDefeat = useCallback(() => {
    duel.gameActions.admitDefeat({ player });
  }, [player]);

  const flipCoin = useCallback(() => {

    duel.gameActions.flipCoin({ player });
  }, [])

  useAnchoredMenu(duel, menuRef, () => ({ kind: "object3d", object: transform }), [transform]);

  const freeMonsterZones = field.monsterZone.filter((zone) => !zone).length;

  return (
    <>
    <CardMenu key="global-events-actions-menu" cols={2} menuRef={menuRef}>
      <button type="button" className="ygo-card-item" onClick={newNote}>
        Add Notes
      </button>
      <button
        className="ygo-card-item"
        disabled={freeMonsterZones === 0}
        type="button"
        onClick={() => duel.gameActions.createToken({ position: "faceup-attack" })}
      >
        Create Token ATK
      </button>
      <button
        className="ygo-card-item"
        disabled={freeMonsterZones === 0}
        type="button"
        onClick={() => duel.gameActions.createToken()}
      >
        Create Token DEF
      </button>
      <button type="button" className="ygo-card-item" onClick={() => (solo ? newRandomPlayerHand() : setPendingConfirm("random-hand"))}>
        New Random Hand
      </button>
      <button type="button" className="ygo-card-item" onClick={shuffleHand}>
        Shuffle Hand
      </button>
      <button type="button" className="ygo-card-item" onClick={showHand}>
        Reveal Hand
      </button>
      <button type="button" className="ygo-card-item" onClick={diceRoll}>
        Roll dice
      </button>

      <button type="button" className="ygo-card-item" onClick={flipCoin}>
        Flip Coin
      </button>

      <button type="button" className="ygo-card-item" onClick={() => (solo ? ripCardFromHandRandom() : setPendingConfirm("random-handrip"))}>
        Random Handrip
      </button>

      {/* Irreversible — kept apart from the everyday actions, and confirmed first. */}
      <div className="ygo-card-menu-danger-divider" />
      <button type="button" className="ygo-card-item ygo-card-item-danger" onClick={() => setPendingConfirm("destroy-all")}>
        Destroy all Cards
      </button>
      <button type="button" className="ygo-card-item ygo-card-item-danger" onClick={() => setPendingConfirm("admit-defeat")}>
        Admit Defeat
      </button>
    </CardMenu>

    <ConfirmDialog
      visible={pendingConfirm === "destroy-all"}
      title="Destroy all cards?"
      confirmLabel="Destroy all"
      onCancel={cancelConfirm}
      onConfirm={() => { setPendingConfirm(null); destroyAllCards(); }}
    >
      Every card on your side of the field will be sent to the Graveyard.
    </ConfirmDialog>

    <ConfirmDialog
      visible={pendingConfirm === "random-hand"}
      title="Get a new random hand?"
      confirmLabel="New hand"
      onCancel={cancelConfirm}
      onConfirm={() => { setPendingConfirm(null); newRandomPlayerHand(); }}
    >
      Your whole hand goes back into your deck and you get as many random cards from it. The duel log shows it to your opponent.
    </ConfirmDialog>

    <ConfirmDialog
      visible={pendingConfirm === "random-handrip"}
      title="Send a random card from your hand to the Graveyard?"
      confirmLabel="Send it"
      onCancel={cancelConfirm}
      onConfirm={() => { setPendingConfirm(null); ripCardFromHandRandom(); }}
    >
      One card from your hand, picked at random, goes to your Graveyard.
    </ConfirmDialog>

    <ConfirmDialog
      visible={pendingConfirm === "admit-defeat"}
      title="Admit defeat?"
      confirmLabel="Admit defeat"
      onCancel={cancelConfirm}
      onConfirm={() => { setPendingConfirm(null); admitDefeat(); }}
    >
      You will lose this duel. This can't be undone.
    </ConfirmDialog>
    </>
  );
}
