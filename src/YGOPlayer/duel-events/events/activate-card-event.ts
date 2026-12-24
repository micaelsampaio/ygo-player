// if origin && zoen
// new Move card
// on complete -> start
import { placesScale } from "../../domain/pendulum";
import * as THREE from "three";
import type { DuelEventHandlerProps } from "../types";
import { YGODuelEvents, YGOGameUtils } from "ygo-core";
import { YGOTaskSequence } from "../../core/components/tasks/YGOTaskSequence";
import { YGOCommandHandler } from "../../core/components/YGOCommandHandler";
import { GameCard } from "../../game/GameCard";
import {
  getCardRotationFromFieldZoneData,
  getGameZone,
  getZonePositionFromZoneData,
  isCardTransformFlipDown,
} from "../../scripts/ygo-utils";
import { MoveCardEventHandler } from "./move-card-event";
import { CallbackTransition } from "../utils/callback";
import { PositionTransition } from "../utils/position-transition";
import { WaitForSeconds } from "../utils/wait-for-seconds";
import { ChangeCardPositionHandler } from "./change-card-position";
import {
  CardActivationEffect,
  GameModalOverlayMesh,
  disposeEffectMesh,
} from "../../game/meshes/mesh-utils";
import { GameCardHand } from "../../game/GameCardHand";
import { RotationTransition } from "../utils/rotation-transition";
import { modalOverlayFade, moveAndRotate } from "../utils/animation-builders";
import { startBotSpotlight, takeBotActivation } from "../bot-spotlight";
import { chainLinkLiftTasks } from "../utils/chain-fx";
import { MultipleTasks } from "../utils/multiple-tasks";
import { activatedEffectRanges, activatedEffectText } from "../../domain/activated-effect";

interface ActivateCardHandlerProps extends DuelEventHandlerProps {
  event: YGODuelEvents.Activate;
}

export class ActivateCardHandler extends YGOCommandHandler {
  private command: YGOCommandHandler | undefined;
  private cancelSpotlight: (() => void) | undefined;

  constructor(private props: ActivateCardHandlerProps) {
    super("send_card_to_gy_command");
  }

  public start(): void {
    const { duel, event } = this.props;

    // The bot's activation: spotlight the card for a beat first (bot-spotlight.ts).
    if (takeBotActivation(duel, event.commandId)) {
      this.cancelSpotlight = startBotSpotlight(this.props, event, () => {
        this.cancelSpotlight = undefined;
        this.startActivation();
      });
      return;
    }
    this.startActivation();
  }

  private startActivation(): void {
    const { event } = this.props;

    if (event.originZone && event.zone) {
      this.startMoveCommand();
    } else if (
      event.previousPosition === "facedown" && (event.zone?.startsWith("M") || event.zone?.startsWith("EMZ") || event.zone?.startsWith("S"))
    ) {
      this.startChangeCardPositionCommand();
    } else {
      this.startActivateCommand();
    }
  }

  private startMoveCommand() {
    const { event } = this.props;

    this.command = new MoveCardEventHandler({
      ...this.props,
      event: {
        id: event.id,
        originZone: event.originZone!,
        zone: event.zone,
        player: event.player,
        type: "Move Card",
      },
      onCompleted: () => {
        this.command?.finish();
        this.command = undefined;
        this.startActivateCommand();
      },
    });
    this.command.start();
  }

  private startChangeCardPositionCommand() {
    const { event } = this.props;

    this.command = new ChangeCardPositionHandler({
      ...this.props,
      event: {
        ...event,
        type: YGODuelEvents.LogType.ChangeCardPosition,
        id: event.id,
        player: event.player,
        originZone: event.zone,
        previousPosition: event.previousPosition,
        position: event.position,
      },
      onCompleted: () => {
        this.command?.finish();
        this.command = undefined;
        this.startActivateCommand();
      },
    });
    this.command.start();
  }

  private startActivateCommand() {
    const { ygo, duel, event } = this.props;

    const cardReference = ygo.state.getCardById(event.id, event.zone);
    const zoneData = YGOGameUtils.getZoneData(event.zone);
    const cardZone = getGameZone(duel, zoneData);
    const sequence = new YGOTaskSequence();
    const field = duel.fields[zoneData.player];
    let modalDuration = 0.4;

    // The opponent's activations get a banner (ui/components/activation-banner); purely visual.
    duel.events.dispatch("card-activated", {
      cardId: event.id,
      commandId: event.commandId,
      name: cardReference?.name,
      frameType: cardReference?.frameType,
      player: event.player,
      chainLink: event.chainLink,
      ...(placesScale(event, cardReference) && (event.chainLink ?? 1) === 1 ? { scale: true } : {}),
      // Only the effect it used (by where it was activated), not the whole card (item 54).
      desc: activatedEffectText(cardReference, event),
      // A click on the banner opens the card's detail, that effect underlined (item 59).
      card: cardReference ?? undefined,
      highlight: activatedEffectRanges(cardReference, event),
    });

    if (duel.settings.getConfigFromPath("showCardWhenPlayed")) {
      duel.gameActions.setSelectedCard({
        player: zoneData.player,
        card: cardReference,
        force: true,
      })
    }

    if (zoneData.zone === "GY" || zoneData.zone === "B") {
      const card = new GameCard({ duel, card: cardReference, player: zoneData.player, stats: false });
      const startPosition: THREE.Vector3 = getZonePositionFromZoneData(
        duel,
        zoneData
      ).clone();
      const startRotation: THREE.Euler = getCardRotationFromFieldZoneData(
        duel,
        cardReference,
        zoneData
      ).clone();
      card.gameObject.position.copy(startPosition);
      card.gameObject.rotation.copy(startRotation);

      const cardOverlay = card.gameObject.clone();
      card.destroy();

      duel.core.sceneOverlay.add(cardOverlay);

      CardActivationEffect({
        duel,
        card: cardOverlay,
        startTask: this.props.startTask,
        playSound: this.props.playSound,
      });

      this.createActivationEffect(sequence, cardOverlay, startPosition);
    } else if (zoneData.zone === "H") {
      const card: GameCardHand = field.hand.getCardFromCardIdAnZoneIndex(event.id, zoneData.zoneIndex - 1);
      const startPosition: THREE.Vector3 = card.position.clone();
      const startRotation: THREE.Euler = card.gameObject.rotation.clone();
      const isFlipDown = isCardTransformFlipDown(card.gameObject);

      // The opponent's hand card is revealed in place by its activation (hidden information).
      card.syncFaces();
      card.setIsVisible(true);

      const cardOverlay = card.gameObject.clone();
      duel.core.sceneOverlay.add(cardOverlay);
      card.gameObject.visible = false;

      const up = new THREE.Vector3(0, 1, 0);
      up.applyQuaternion(card.gameObject.quaternion);

      card.isUiElementClick = false;
      card.isUiElementHover = false;

      CardActivationEffect({
        duel,
        delay: isFlipDown ? 0.15 : 0,
        card: cardOverlay,
        startTask: this.props.startTask,
        playSound: this.props.playSound,
      });

      const originalRotation = card.gameObject.rotation.clone();

      if (isFlipDown) {
        modalDuration += 0.35;
        const rotation = originalRotation.clone();
        rotation.y = 0;

        sequence.add(new RotationTransition({
          gameObject: cardOverlay,
          duration: 0.25,
          rotation: rotation
        }))
      }

      this.createActivationEffect(sequence, cardOverlay, startPosition, up);

      sequence.add(
        new CallbackTransition(() => {
          card.gameObject.visible = true;
          card.gameObject.position.copy(startPosition);
          card.gameObject.rotation.copy(startRotation);
          card.isUiElementClick = true;
          card.isUiElementHover = true;
        })
      );
    } else if (cardZone) {
      const card = getGameZone(duel, zoneData)!.getGameCard();
      card.syncFaces();

      card.hideCardStats();

      const cardOverlay = card.gameObject.clone();
      duel.core.sceneOverlay.add(cardOverlay);

      card.gameObject.visible = false;

      CardActivationEffect({
        duel,
        card: cardOverlay,
        startTask: this.props.startTask,
        playSound: this.props.playSound,
      });

      this.createActivationEffect(
        sequence,
        cardOverlay,
        card.gameObject.position.clone()
      );

      sequence.add(
        new CallbackTransition(() => {
          card.gameObject.visible = true;
          card.updateCardStats(zoneData);
        })
      );
    } else {
      this.props.onCompleted();
    }


    const modal = GameModalOverlayMesh();
    modal.material.opacity = 0;
    duel.core.scene.add(modal);
    duel.core.enableRenderOverlay();

    this.props.startTask(
      modalOverlayFade(modal.material, {
        fadeIn: 0.25,
        hold: modalDuration,
        fadeOut: 0.25,
        onDone: () => disposeEffectMesh(modal),
      })
    );

    sequence.add(
      new CallbackTransition(() => {
        duel.core.disableRenderOverlay();
        this.props.onCompleted();
      })
    );

    this.props.startTask(sequence);
  }

  public createActivationEffect(
    seq: YGOTaskSequence,
    card: THREE.Object3D,
    startPos: THREE.Vector3,
    axis: THREE.Vector3 = new THREE.Vector3(0, 0, 1)
  ) {
    const position = startPos.clone();
    const rotation = card.rotation.clone();
    position.add(axis);
    const lift = new PositionTransition({ gameObject: card, position, duration: 0.25 });
    const settle = moveAndRotate(card, { position: startPos, rotation, duration: 0.15 });
    // A chain link (Master Duel): the lifted card also grows, tilts and gets a golden rim (chain-fx.ts).
    const chain = this.props.event.chainLink
      ? chainLinkLiftTasks(card, { liftDuration: 0.25, holdDuration: 0.5, settleDuration: 0.15 })
      : null;
    seq
      .add(chain ? new MultipleTasks(lift, chain.lift) : lift)
      .add(new WaitForSeconds(0.5))
      .add(chain ? new MultipleTasks(settle, chain.settle) : settle);
  }

  public finish(): void {
    this.cancelSpotlight?.();
    this.cancelSpotlight = undefined;
    this.command?.finish();
  }
}
