import { BaseControllerCommand } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { inRecover } from "./recover";

export class Redo extends BaseControllerCommand {
  constructor(private duel: YGODuel, private commandId: number) {
    super();
    this.type = "REDO";
  }

  exec(): void {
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
