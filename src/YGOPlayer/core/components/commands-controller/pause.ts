import { BaseControllerCommand } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";

/** Stops playing. Waits its turn, and never moves the board: by then the moves before it have brought it where the server paused. */
export class Pause extends BaseControllerCommand {
  constructor(private duel: YGODuel) {
    super();
    this.type = "PAUSE";
  }

  exec(): void {
    this.duel.commands.setState(YGOCommandsControllerState.IDLE);
  }
}
