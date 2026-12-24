import { YGOClientType, YGOGameUtils } from "ygo-core";
import { ASSIST_FREE_FORM_NOTICE, AssistMove, assistRouteFor } from "../../domain/assist-routing";
import type { CardRefData } from "../../domain/assist-prompt";
import { Card, FieldZone } from "ygo-core";
import type { Command } from "ygo-core";
import { ActionCardSelection } from "../../actions/ActionSelectCard";
import { CardZone } from "../../game/CardZone";
import type { YGODuel } from "../YGODuel";
import { cardNameFor, challengeMark } from "../../domain/readable-card";
import { leftmostZone } from "../../domain/zone-order";

/** The card's name in the line over the board; `zone`: where it comes from. */
export const cardLabel = (duel: YGODuel, card: Card, zone: string | undefined): string => (zone ? cardNameFor(duel, card, zone) : card.name) || "this card";
export const zoneTitle = (duel: YGODuel, card: Card, zone: string | undefined): string => `Choose a zone for ${cardLabel(duel, card, zone)}`;

/** The engine ref a card-menu move names its card by. */
export const refPayload = (ref: CardRefData): Record<string, unknown> => ({ id: ref.code, ctrl: ref.ctrl, loc: ref.loc, seq: ref.seq });

/**
 * YGOGameActions, split by action family: this base holds what every family
 * uses (the duel, the zone/card picker, the Assisted Mode router and the
 * exec helpers); SummonActions, CardActions and DuelActions add the
 * commands on top, and YGOGameActions is the last of the chain.
 */
export class GameActionsBase {
  protected duel: YGODuel;
  protected cardSelection: ActionCardSelection;

  constructor(duel: YGODuel) {
    this.duel = duel;
    this.cardSelection =
      this.duel.gameController.getComponent<ActionCardSelection>(
        "action_card_selection"
      );
  }

  protected clearAction() {
    this.duel.events.dispatch("clear-ui-action");
  }

  /** Shows the card in the card window. `zone`: where it is (or was just put); `force`: it was turned up. */
  public setSelectedCard({ card, force = false, player, zone }: { card: Card | null, force?: boolean, player?: number, zone?: string }) {
    if (!force) {
      // A challenge's hidden card, whoever may see or control the opponent's cards here. Without a
      // zone it is taken as a card on the field.
      const owner = player ?? card?.originalOwner ?? 0;
      const mark = card ? challengeMark(this.duel, card, zone ?? YGOGameUtils.createZone("S", owner), card.position) : undefined;
      if (mark === false) return;
      if (mark === true) {
        this.duel.events.dispatch("set-selected-card", { card, player });
        return;
      }
      const position = card?.position ?? null;
      const cardOwner = card?.originalOwner ?? -1;
      const showCards = Number.isInteger(player) ? this.duel.fields[player!].settings.showCards : true;

      if (!showCards && cardOwner >= 0) {

        if (!this.duel.perspective.isPlayerPOV(cardOwner) && position && position.includes("facedown")) {
          return;
        }
      }
    }

    this.duel.events.dispatch("set-selected-card", { card, player });
  }

  /**
   * Assisted Mode: when the engine currently offers this exact move for this
   * card, make it through the engine (duel.assist.choose) — the engine runs
   * the effect and the panel then shows its prompts for the human to answer.
   * Returns true when it did. Otherwise (no match) the caller falls back to
   * the free-form move, with a short notice that the engine can't follow it.
   */
  protected routeAssisted(move: AssistMove, card: Card, originZone: FieldZone | undefined, payload: (ref: CardRefData) => Record<string, unknown> = refPayload): boolean {
    const duel = this.duel;
    const assist = duel.assist;
    if (!assist || duel.client?.type !== YGOClientType.PLAYER || !duel.ygo?.options?.assistedMode) return false;
    const controller = duel.assistController;
    const route = assistRouteFor(controller.options, move, card.id, originZone);
    if (route.kind === "freeForm") {
      duel.events.dispatch("assist-notice", { message: ASSIST_FREE_FORM_NOTICE });
      return false;
    }
    this.clearAction();
    if (route.kind === "blocked") {
      duel.events.dispatch("assist-notice", { message: route.message });
      return true;
    }
    const choose = (ref: CardRefData) => controller.choose({ commandType: move, data: payload(ref) });
    duel.events.dispatch("assist-choice-start", { code: card.id });
    const done = route.kind === "choose"
      ? choose(route.ref)
      // Continue past the open window, then make the move if the engine now lists it.
      : controller.choose({ commandType: "Pass", data: {} })
        .then(() => controller.query())
        .then((next) => {
          const again = assistRouteFor(next, move, card.id, originZone);
          if (again.kind === "choose") return choose(again.ref);
          return { notices: [`${(originZone ? cardNameFor(duel, card, originZone) : card.name) || "That card"} can't do that right now.`] };
        });
    done
      .then((res) => duel.events.dispatch("assist-choice-done", { notices: res?.notices }))
      .catch((error: unknown) => duel.events.dispatch("assist-choice-done", { error }));
    return true;
  }

  /**
   * Clear the pending UI action, have the player pick one of `getZones()`,
   * then exec the command `build` makes for that zone.
   */
  protected selectZoneThen(
    getZones: () => CardZone[],
    build: (zone: FieldZone, player: number) => Command,
    { skipIfNoZones = false, title }: { skipIfNoZones?: boolean; title?: string } = {}
  ) {
    this.clearAction();
    const player = this.duel.serverActions.getActivePlayer();
    const zones = getZones();
    if (skipIfNoZones && zones.length === 0) return;

    this.pickZone(zones, (cardZone) => this.duel.execCommand(build(cardZone.zone, player)), { title });
  }

  /**
   * Have the player pick one of `zones` on the field, or, with the "auto place" setting on, take
   * the leftmost free one at once (Main Monster / Spell & Trap zones before the Extra Monster Zones).
   */
  protected pickZone(zones: CardZone[], onPicked: (cardZone: CardZone) => void, { showConfirm, title }: { showConfirm?: boolean; title?: string } = {}) {
    if (this.duel.settings?.getConfigFromPath("autoPlaceZone") && zones.length > 0) {
      onPicked(leftmostZone(zones));
      return;
    }
    this.cardSelection.startSelection({
      zones,
      selectionType: "zone",
      ...(showConfirm === undefined ? {} : { showConfirm }),
      ...(title === undefined ? {} : { title }),
      onSelectionCompleted: onPicked,
    });
  }

  /**
   * One-shot command on `card` ({ player, id, ...extra }). `clear` says
   * whether the pending UI action is cleared first: banish, flip,
   * changeBattlePosition, toDeck and disapear leave it as is.
   */
  protected execOnCard(
    CommandClass: new (data: never) => Command,
    { card, player, ...extra }: { card: Card; player?: number; [key: string]: unknown },
    { clear = true }: { clear?: boolean } = {}
  ) {
    if (clear) this.clearAction();
    // Each command class types its own data; this one builds { player, id, ...extra } for any of them.
    const CardCommand = CommandClass as new (data: Record<string, unknown>) => Command;
    this.duel.execCommand(
      new CardCommand({
        player: player ?? this.duel.serverActions.getActivePlayer(),
        id: card.id,
        ...extra,
      })
    );
  }
}
