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
      this.duel.ygo.undo();
      return;
    }

    inRecover(this.duel, () => {
      this.duel.ygo.goToCommand(this.commandId)
      this.duel.ygo.undo();
    });
    this.duel.updateField();
    this.duel.clearActions();
  }
}