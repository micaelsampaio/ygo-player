import { lacksMove, placeOf, stopsForMissingMove } from "./missing-move";
import type { YGODuel } from "../../YGODuel";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import { inRecover } from "./recover";

export class Undo extends BaseControllerCommand {

  constructor(private duel: YGODuel, private commandId: number) {
    super();
    this.type = "UNDO"
    this.addTag(ControllerCommandTag.EXEC_IMMEDIATLY);
  }

  exec(): void {

    if (this.duel.commands.isRecovering()) {
      // It failed here, so there is nothing of it to undo.
      if (lacksMove(this.duel, this.commandId)) return;
      this.duel.ygo.undo();
      return;
    }

    let missing = false;
    inRecover(this.duel, () => {
      // Now that what waited has been applied: the move can have been among it.
      missing = lacksMove(this.duel, this.commandId);
      if (missing) return;
      // A pass is never undone alone but with the move before it, so this holds for one that was already so too.
      this.duel.ygo.goToCommand(placeOf(this.duel, this.commandId))
      this.duel.ygo.undo();
    });
    if (missing) stopsForMissingMove(this.duel, this.commandId);
    this.duel.updateField();
    this.duel.clearActions();
  }
}