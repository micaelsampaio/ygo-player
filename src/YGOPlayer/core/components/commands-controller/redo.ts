import { stopsForMissingMove } from "./missing-move";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { inRecover } from "./recover";

export class Redo extends BaseControllerCommand {
  constructor(private duel: YGODuel, private commandId: number) {
    super();
    this.type = "REDO";
    // Catching up: in its place among the moves, not after them all.
    if (duel.commands.isRecovering()) this.addTag(ControllerCommandTag.EXEC_IMMEDIATLY);
  }

  exec(): void {
    if (stopsForMissingMove(this.duel, this.commandId)) return;
    if (this.duel.commands.isRecovering()) {
      this.duel.ygo.goToCommand(this.commandId)
      this.duel.ygo.redo();
      return;
    }

    if (this.duel.ygo.peek()?.commandId !== this.commandId) {
      if (!inRecover(this.duel, () => this.duel.ygo.goToCommand(this.commandId))) {
        this.duel.updateField();
        return;
      }
    }

    this.duel.updateField();
    this.duel.commands.setState(YGOCommandsControllerState.PLAYING_COMMAND);
    this.duel.ygo.redo();
  }
}
