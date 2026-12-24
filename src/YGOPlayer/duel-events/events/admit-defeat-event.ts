import type { DuelEventHandlerProps } from "../types";
import { YGODuelEvents } from "ygo-core";
import { YGOCommandHandler } from "../../core/components/YGOCommandHandler";

interface AdmitDefeatEventHandlerProps extends DuelEventHandlerProps {
  event: YGODuelEvents.AdmitDefeat;
}

export class AdmitDefeatEventHandler extends YGOCommandHandler {
  private props: AdmitDefeatEventHandlerProps;
  private timeoutId?: ReturnType<typeof setTimeout>;

  constructor(props: AdmitDefeatEventHandlerProps) {
    super("admit_defeat_command");
    this.props = props;
  }

  public start(): void {
    // On screen and told already (YGODuel.showEndGame).
    if (this.props.duel.endShownByHost) {
      this.timeoutId = setTimeout(() => this.props.onCompleted(), 0);
      return;
    }

    this.props.duel.events.dispatch("set-ui-menu", {
      group: "game-overlay",
      type: "duel-endgame-overlay",
      data: {
        loser: this.props.event.player
      }
    })

    this.props.duel.endDuel();

    // Admit defeat doesn't require visual effects, complete in next frame
    this.timeoutId = setTimeout(() => {
      // Dispatch game-defeat event to notify the web interface
      this.props.duel.events.dispatch("game-defeat", {
        player: this.props.event.player
      });
      this.props.onCompleted();
    }, 0);
  }

  public finish(): void {
    clearTimeout(this.timeoutId);
    this.timeoutId = undefined;
  }
}