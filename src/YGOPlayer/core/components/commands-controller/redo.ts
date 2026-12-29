import { placeOf, stopsForMissingMove } from "./missing-move";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { jumpInRecover } from "./recover";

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
      this.duel.ygo.goToCommand(placeOf(this.duel, this.commandId))
      this.duel.ygo.redo();
      return;
    }

    const from = placeOf(this.duel, this.commandId);
    if (this.duel.ygo.peek()?.commandId !== from) {
      if (!jumpInRecover(this.duel, from)) {
        this.duel.updateField();
        return;
      }
    }

    this.duel.updateField();
    this.duel.commands.setState(YGOCommandsControllerState.PLAYING_COMMAND);
    this.duel.ygo.redo();
  }
}
