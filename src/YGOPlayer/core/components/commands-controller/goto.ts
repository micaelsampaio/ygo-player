import { BaseControllerCommand } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { jumpInRecover } from "./recover";

export class Goto extends BaseControllerCommand {

  constructor(private duel: YGODuel, private commandId: number) {
    super();
    this.type = "GOTO"
  }

  exec(): void {
    if (this.duel.commands.isRecovering()) {
      this.duel.ygo.goToCommand(this.commandId)
      return;
    }

    jumpInRecover(this.duel, this.commandId);
    this.duel.commands.setState(YGOCommandsControllerState.IDLE);
    this.duel.updateField();
    this.duel.clearActions();
  }
}