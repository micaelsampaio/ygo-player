import { stopsForMissingMove } from "./missing-move";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { inRecover } from "./recover";

export class Goto extends BaseControllerCommand {

  constructor(private duel: YGODuel, private commandId: number) {
    super();
    this.type = "GOTO"
    // Catching up: in its place among the moves, not after them all.
    if (duel.commands.isRecovering()) this.addTag(ControllerCommandTag.EXEC_IMMEDIATLY);
  }

  exec(): void {
    if (stopsForMissingMove(this.duel, this.commandId)) return;
    if (this.duel.commands.isRecovering()) {
      this.duel.ygo.goToCommand(this.commandId)
      return;
    }

    inRecover(this.duel, () => this.duel.ygo.goToCommand(this.commandId));
    this.duel.commands.setState(YGOCommandsControllerState.IDLE);
    this.duel.updateField();
    this.duel.clearActions();
  }
}