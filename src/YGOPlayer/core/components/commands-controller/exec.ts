import { Command, YGOCommandScope } from "ygo-core";
import { BaseControllerCommand, ControllerCommandTag } from "./commands";
import type { YGODuel } from "../../YGODuel";
import { YGOCommandsControllerState } from "./state";
import { moveAlreadySo, moveFailed } from "./missing-move";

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
      if (result?.success !== false) return;
      if (alreadySo(this.duel, this.command)) moveAlreadySo(this.duel, this.command.commandId);
      else this.failed(new Error(`the core refused ${this.commandType}`));
    } catch (error) {
      this.failed(error);
      throw error;
    }
  }

  /**
   * This board now lacks a move of the server: asks for the duel again. Not for a move of the state the
   * page was given (the answer would be the same one). Nor does the page play on: undone moves this one
   * was to replace are still in its list.
   */
  private failed(error: unknown) {
    moveFailed(this.duel, this.command.commandId);
    this.duel.commands.setState(YGOCommandsControllerState.IDLE);
    if (!this.hasTag(ControllerCommandTag.EXEC_IMMEDIATLY)) this.duel.serverActions.askAfterFailedMove(error);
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
