import { lacksMove, stopsForMissingMove } from "./missing-move";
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
    // An undo without the id of its move undoes the last one.
    const named = typeof this.commandId === "number";

    if (this.duel.commands.isRecovering()) {
      if (named && stopsForMissingMove(this.duel, this.commandId)) return;
      this.duel.ygo.undo();
      return;
    }

    let missing = false;
    inRecover(this.duel, () => {
      // Now that what waited has been applied: the move can have been among it.
      missing = named && lacksMove(this.duel, this.commandId);
      if (missing) return;
      if (named) this.duel.ygo.goToCommand(this.commandId)
      this.duel.ygo.undo();
    });
    if (missing) stopsForMissingMove(this.duel, this.commandId);
    this.duel.updateField();
    this.duel.clearActions();
  }
}