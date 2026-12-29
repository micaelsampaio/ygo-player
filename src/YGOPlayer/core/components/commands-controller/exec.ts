import { Command, YGOCommandScope } from "ygo-core";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { moveFailed } from "./missing-move";

/**
 * The core refused a move the server made, so this board already differed from the server's. No harm
 * when it is where the move leads anyway: priority already with that player (an "ok" in the chat passes
 * it here too), a player already in that state. Every other refusal (a card that is not there, a zone
 * that is taken, a deck too small) means the move is missing.
 */
function alreadySo(duel: YGODuel, command: Command): boolean {
  const { player, state } = (command.data ?? {}) as { player: number; state?: unknown };
  if (command.baseType === "PlayerPriorityCommand") return duel.ygo.state.turnPriority === player;
  if (command.baseType === "PlayerStateCommand") return duel.ygo.getField(player).state === state;
  return false;
}

export class Exec extends BaseControllerCommand {

  /** While catching up: the core refused the move and the board is not where it leads. */
  public missing = false;

  constructor(private duel: YGODuel, private command: Command) {
    super();
    this.type = "EXEC"
    if (duel.commands.isRecovering()) {
      this.addTag(ControllerCommandTag.EXEC_IMMEDIATLY);
    }
  }

  get commandType() {
    return this.command.baseType;
  }

  exec(): void {
    try {
      const result = this.apply();
      if (result?.success === false && !alreadySo(this.duel, this.command)) moveFailed(this.duel, this.command.commandId);
    } catch (error) {
      moveFailed(this.duel, this.command.commandId);
      throw error;
    }
  }

  private apply() {
    if (this.duel.commands.isRecovering()) {
      this.missing = true; // unless it goes through
      const result = this.duel.ygo.exec(this.command);
      this.missing = result?.success === false && !alreadySo(this.duel, this.command);
      return result;
    }

    if (this.command.scope !== YGOCommandScope.GAME) {
      this.duel.commands.setState(YGOCommandsControllerState.PLAYING_COMMAND);
    } else {
      this.duel.commands.setState(YGOCommandsControllerState.PLAYING);
    }

    return this.duel.ygo.exec(this.command);
  }
}
