import { JSONCommand, YGOClient, YGOCommands, YGOGameUtils, YGOServerGameStateData } from "ygo-core";
import { inRecover } from "./components/commands-controller/recover";
import type { YGOCommandPayload, YGOReplayData, YGOServerCommandRequest } from "ygo-core";
import type { YGODuel } from "./YGODuel";
import { Command } from "ygo-core";
import { YGOTimerUtils } from "../scripts/timer-utils";
import { YGOComponent } from "./YGOComponent";
import { Exec } from "./components/commands-controller/exec";
import { YGOPlayerRemoteActions } from "ygo-core";
import { markBotActivation } from "../duel-events/bot-spotlight";
import { duelRoomId, roomEventFor } from "./room-events";
import { timelineAllowed } from "./timeline-allowed";

/** Server commands that move the duel's timeline instead of adding to it. */
const TIMELINE_MOVES = new Set([
  "ygo:commands:previous", "ygo:commands:next", "ygo:commands:play", "ygo:commands:goto_command",
]);

/** The fields of a server message read before knowing which message it is. */
type ServerMessageFields = { type?: string; reason?: unknown; replay?: YGOReplayData; error?: unknown };

/** A player index carried in a remote action's payload (e.g. RevealExtraDeck's sourcePlayer). */
function payloadPlayer(payload: unknown, key: "sourcePlayer" | "targetPlayer"): number | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === "number" ? value : undefined;
}

/** Shown when the server no longer has this duel after a reconnect. */
export const DUEL_GONE_MESSAGE = "The connection to the duel server was lost and this duel ended on the server (it may have restarted). It can't continue.";

/** A resume not answered within this long counts as refused (its held commands then play). */
export const RESUME_TIMEOUT_MS = 8_000;

/** A drop with no resume started within this long stops holding (and blocking) the duel. */
export const RESYNC_LIMIT_MS = 30_000;

/** Live commands held after a drop play anyway when no resume started within this long. */
export const HOLD_LIMIT_MS = 10_000;

/** A page on which move after move fails asks for the whole duel this often at most. */
export const FAILED_MOVE_GAP_MS = 10_000;

/** Shown when the server sent only part of what this client missed. */
export const RESUME_TRUNCATED_MESSAGE = "Some of the duel's moves could not be caught up after the reconnect: reload the page to see the board as it is.";

/**
 * ygo-core's OUT_OF_SYNC_REASON (server/hidden-info-client.ts, item 107): the server refused a
 * command because this client's board isn't the server's (an attack from a zone the server has
 * empty). Kept as text here so the player matches it whatever ygo-core build it runs with.
 */
export const OUT_OF_SYNC_REASON = "Your board is out of sync with the server: reload the duel";

/** A server:exec payload's command id (-1: none). */
function commandIdOf(payload: unknown): number {
  const id = (payload as { data?: { command?: { commandId?: unknown } } } | null | undefined)?.data?.command?.commandId;
  return typeof id === "number" ? id : -1;
}

const typeOf = (payload: unknown) => (payload as ServerMessageFields | null | undefined)?.type ?? "";
const isStep = (payload: unknown) => TIMELINE_MOVES.has(typeOf(payload));
const isPause = (payload: unknown) => typeOf(payload) === "ygo:commands:pause";

export class YGOServerActions extends YGOComponent {
  private timers: YGOTimerUtils;
  private nextPlayerActionCooldown: number;

  constructor(private duel: YGODuel, private client: YGOClient) {
    super("server-actions");
    this.timers = new YGOTimerUtils();
    this.nextPlayerActionCooldown = Date.now();
    this.registerClientEvents();
  }

  public server = {
    getGameState: () => {
      this.timers.setTimeout(() => {
        this.client.send("server:game-state");
      }, 1);
    },
    setClientReady: () => {
      this.client.send("client:ready");
    },
    /** The server's full replay (hidden information: only once the match is over). */
    requestReplay: (timeoutMs = 5000): Promise<YGOReplayData> => {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.replayRequests = this.replayRequests.filter(r => r.resolve !== resolve);
          reject(new Error("The server did not send the replay"));
        }, timeoutMs);
        this.replayRequests.push({ resolve, reject, timer });
        this.client.send("server:replay");
      });
    },
  }

  /**
   * Room-scoped requests outside ygo-core's command stream (room-events.ts):
   * puzzle:state, puzzle:retry, duel:preferences:set, duel:deck:search /
   * duel:deck:take. False when this duel isn't played in a server room.
   */
  public room = {
    id: (): string | null => duelRoomId(this.duel.ygo?.options),
    send: (event: string, data: Record<string, unknown> = {}): boolean => {
      const roomId = this.room.id();
      if (!roomId) return false;
      this.client.send(event, { ...data, roomId });
      return true;
    },
  }

  /**
   * The server's moves that came before the board and the UI were up (YGODuel.started), in order:
   * there is no duel to play them on until its cards are downloaded, and no UI to show a defeat.
   */
  private early: { payload: unknown; boardBuilt: boolean }[] = [];

  /**
   * Plays them. What came before the board was built is caught up at once, as the moves the duel was
   * opened with, the start of the duel too (undone moves stay undone). The rest (the opening of a duel
   * that waited for this board) and a defeat play as usual.
   */
  public playEarly(): void {
    const early = this.early;
    this.early = [];
    this.duel.commands.drainFailed = false;
    let toCatchUp: (() => void)[] = [];
    // All that follow each other at once, in one go.
    const catchUp = () => {
      const plays = toCatchUp;
      toCatchUp = [];
      if (plays.length) inRecover(this.duel, () => plays.forEach((play) => play()));
    };
    for (const { payload, boardBuilt } of early) {
      const { type, data } = payload as { type?: string; data?: { command?: { type?: string } } };
      const play = () => { void this.processServerCommand("server:exec", payload); };
      const caughtUp = type === "ygo:replay:start" || (type === "ygo:commands:exec" && data?.command?.type !== "AdmitDefeatCommand");
      if (!boardBuilt && caughtUp) {
        toCatchUp.push(play);
        continue;
      }
      catchUp();
      play();
    }
    catchUp();
    if (early.length) this.duel.updateField();
    if (this.duel.commands.drainFailed) this.askAfterFailedMove(new Error("a move that came while the page loaded failed"));
  }

  /** The board resync was offered for an out-of-sync refusal (once per duel, no loop). */
  private outOfSyncResynced = false;

  /** Moves the server sent so far: an answer it gave before a later one may be outdated. */
  public movesReceived = 0;

  /** The newest ygo:commands:exec id this client played (-1: none yet). */
  private lastCommandId = -1;
  /** The ids played, so a command the resume and the live socket both deliver plays once. */
  private playedIds = new Set<number>();
  /**
   * From the socket's disconnect until the resume is answered: where the resume asks from (the
   * newest id played before the drop), and the live commands that come meanwhile — the new socket
   * gets live commands as soon as it connects, before the missed ones arrive, and they must not
   * play out of order or move the resume point past the gap.
   */
  private resync: { from: number; live: unknown[] } | null = null;
  private resuming = false;
  /** Drops so far, and a reconnect that came while a resume was still waiting: it resumes again. */
  private drops = 0;
  private reconnectedMeanwhile = false;

  get lastReceivedCommandId(): number {
    return this.lastCommandId;
  }

  /** Moves and timeline steps the server sent, for the start of the duel (ygo:replay:start). */
  private stepsReceived = 0;

  /** The socket is away or the resume after it isn't answered yet: no move can reach the engine. */
  get resyncing(): boolean {
    return this.resync !== null;
  }

  private offReconnect: (() => void) | null = null;

  /**
   * The host's socket dropped: hold live commands until the resume (a host that can resume only),
   * and resume on its next reconnect. The hook is taken here, not at mount: the host's assist
   * actions are bound to the duel after the UI mounted.
   */
  public onConnectionDropped(): void {
    this.giveUpRefresh();
    const assist = this.duel.assist;
    if (!assist?.resume || !assist.onReconnect) return;
    this.drops++;
    if (!this.offReconnect) {
      this.offReconnect = assist.onReconnect(() => {
        if (this.resuming) { this.reconnectedMeanwhile = true; return; }
        void this.resumeAfterReconnect().then((outcome) => {
          if (outcome === "resumed") this.room.send("duel:presence", { visible: typeof document === "undefined" || document.visibilityState !== "hidden" });
        });
      });
    }
    if (this.resync) return;
    const resync = { from: this.lastCommandId, live: [] as unknown[] };
    this.resync = resync;
    // Never hold the duel forever: no resume started within the limit (no reconnect yet).
    this.timers.setTimeout(() => { if (this.resync === resync && !this.resuming) void this.flushHeld(); }, RESYNC_LIMIT_MS);
  }

  /**
   * The host's socket reconnected: resume the seat on the server (duel:resume) and play the
   * commands that went out while the socket was away, then the live ones held meanwhile, each
   * once and in order, so the board and the engine agree again. "gone": the server no longer has
   * the duel (it restarted, or the duel ended) — the player is told, and nothing is played on.
   */
  public async resumeAfterReconnect(): Promise<"resumed" | "gone" | "failed"> {
    const resume = this.duel.assist?.resume;
    if (!resume || this.resuming) return "failed";
    this.resuming = true;
    this.reconnectedMeanwhile = false;
    const drops = this.drops;
    const resync = this.resync ?? { from: this.lastCommandId, live: [] };
    this.resync = resync;
    let res: { success?: boolean; commands?: unknown; gone?: boolean; truncated?: boolean } | undefined;
    try {
      // An ack lost with a second drop never settles: a timeout counts as a refusal.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject({ success: false, error: "timeout" }), RESUME_TIMEOUT_MS); });
      try {
        res = (await Promise.race([resume(resync.from), timeout])) as typeof res;
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      // emitEvent rejects with the ack itself when it carries an error.
      res = error as typeof res;
    }
    // The connection went again before the answer: nothing was missed for good yet. Keep the gap (and
    // what came live) for the next reconnect, instead of playing on past it.
    if (!res?.success && !res?.gone && this.drops !== drops) {
      this.resuming = false;
      return this.reconnectedMeanwhile ? this.resumeAfterReconnect() : "failed";
    }
    try {
      if (res?.gone) {
        this.duel.connectionLost = true;
        this.duel.events.dispatch("system-chat-message", { message: DUEL_GONE_MESSAGE });
        this.duel.events.dispatch("assist-notice", { message: DUEL_GONE_MESSAGE });
        this.duel.events.dispatch("render-ui");
        return "gone";
      }
      const missed = res?.success && Array.isArray(res.commands) ? res.commands : [];
      const pending = this.inOrder(missed, resync.live);
      this.resync = null;
      for (const command of pending) await this.playExec(command);
      if (res?.truncated) this.duel.events.dispatch("system-chat-message", { message: RESUME_TRUNCATED_MESSAGE });
      this.duel.events.dispatch("assist-refresh", {});
      return res?.success ? "resumed" : "failed";
    } finally {
      this.resync = null;
      this.resuming = false;
    }
  }

  /**
   * The commands the resume brought and those held meanwhile, each once, in the duel's order. A
   * timeline step has no id of its own: the server gives a missed one its place, a held one goes
   * before the next held command.
   */
  private inOrder(missed: unknown[], live: unknown[]): unknown[] {
    // A server that sends the missed steps has these among them (a pause, which moves nothing, it never sends).
    const held = missed.some(isStep) ? live.filter((command) => !isStep(command)) : live;
    const places = new Map<unknown, number>();
    let next = Number.MAX_SAFE_INTEGER;
    for (const command of [...held].reverse()) {
      if (isStep(command) || isPause(command)) places.set(command, next - 0.5);
      else next = Math.min(next, commandIdOf(command));
    }
    const placeOf = (command: unknown) => places.get(command) ?? commandIdOf(command);
    return [...missed, ...held]
      .filter((command) => !this.playedIds.has(commandIdOf(command)))
      .sort((x, y) => placeOf(x) - placeOf(y));
  }

  /** Holds a live command until the resume after a reconnect is answered (see resync). */
  private hold(command: unknown): void {
    if (!this.resync) return;
    this.resync.live.push(command);
    // No resume started (the reconnect hook never came): never hold the duel forever.
    if (!this.resuming && this.resync.live.length === 1) this.timers.setTimeout(() => void this.flushHeld(), HOLD_LIMIT_MS);
  }

  /** Plays the held live commands when no resume took them over (see HOLD_LIMIT_MS). */
  private async flushHeld(): Promise<void> {
    const resync = this.resync;
    if (!resync || this.resuming) return;
    this.resync = null;
    for (const command of this.inOrder([], resync.live)) await this.playExec(command);
  }

  /** Plays a held or missed server:exec payload (never held again). */
  private async playExec(command: unknown): Promise<void> {
    const resync = this.resync;
    this.resync = null;
    try {
      await this.processServerCommand("server:exec", command);
    } finally {
      this.resync = resync;
    }
  }

  /** The whole duel, asked for again (refreshDuel), until it comes or is given up. */
  private refresh: { error: unknown; timer: ReturnType<typeof setTimeout> } | null = null;
  private refreshAsked = false;

  /**
   * A skipped move failed (YGODuel.skipToNow), or the server moved to one that failed here (askForMove),
   * so this board may differ from the server's: asks it once
   * for the whole duel, as a loaded page does, and builds the board from it. When that is not possible
   * the player is told, with the button that reloads the duel (YGODuel.onBoardDesync).
   */
  public refreshDuel(error: unknown): void {
    if (this.refresh) return;
    // The line is down, or the result is about to show.
    if (this.resync || this.duel.commands.isEnding()) {
      this.duel.onBoardDesync(error);
      return;
    }
    clearTimeout(this.failedMoveTimer);
    this.failedMoveTimer = undefined;
    this.lastRefreshAt = Date.now();
    this.refreshAsked = true;
    this.refresh = { error, timer: setTimeout(() => this.giveUpRefresh(), RESUME_TIMEOUT_MS) };
    this.client.send("server:game-state");
  }

  /** The moves asked for that this page still lacks, and the question about to be sent. */
  private movesAskedFor = new Set<number>();
  private askingForMove = false;
  /** The last answer did not come, or could not be used: from then on only a skip asks. */
  private refreshFailed = false;

  /**
   * An undo or a jump names a move that failed here (missing-move.ts): asks for the whole duel, once
   * for each such move. One that failed in the answer too, or an answer that did not come, is told instead.
   */
  public askForMove(commandId: number): void {
    const error = new Error(`the duel has no move ${commandId}`);
    if (this.refreshFailed || this.movesAskedFor.has(commandId)) {
      // Asked already, and the answer is still to come: it holds this step too.
      if (!this.refresh && !this.askingForMove) this.duel.onBoardDesync(error);
      return;
    }
    this.movesAskedFor.add(commandId);
    if (this.refresh || this.askingForMove) return;
    this.askingForMove = true;
    clearTimeout(this.failedMoveTimer); // one question for both
    this.failedMoveTimer = undefined;
    // Not from inside the server's own message: a duel on this device answers at once, and takes the step into its list after telling it.
    this.timers.setTimeout(() => {
      this.askingForMove = false;
      this.refreshDuel(error);
    }, 1);
  }

  private failedMoveTimer: ReturnType<typeof setTimeout> | undefined;
  private lastRefreshAt = -Infinity;

  /**
   * A move of the server failed here as it played, so the board is wrong from now on: asks for the whole
   * duel, without waiting for an undo or a skip to come across it. At most once in FAILED_MOVE_GAP_MS, and
   * once the line is back. Not for a replay, which has no other board to ask for.
   */
  public askAfterFailedMove(error: unknown): void {
    if (this.duel.config?.gameMode === "REPLAY" || this.overOrEnding()) return;
    if (this.refreshFailed) {
      this.duel.onBoardDesync(error);
      return;
    }
    // The answer to a question that is on its way has this move too.
    if (this.refresh || this.askingForMove || this.failedMoveTimer) return;
    const ask = () => {
      this.failedMoveTimer = undefined;
      if (this.overOrEnding()) return;
      if (this.resync) this.failedMoveTimer = setTimeout(ask, 1000);
      else this.refreshDuel(error);
    };
    this.failedMoveTimer = setTimeout(ask, Math.max(1, this.lastRefreshAt + FAILED_MOVE_GAP_MS - Date.now()));
  }

  /** The result shows, or is about to; or the server no longer has the duel. No board is asked for then. */
  private overOrEnding(): boolean {
    return this.duel.commands.isEnding() || this.duel.isGameActive === false || !!this.duel.connectionLost;
  }

  private giveUpRefresh(): void {
    const { refresh } = this;
    if (!refresh) return;
    clearTimeout(refresh.timer);
    this.refresh = null;
    this.refreshFailed = true;
    if (!this.overOrEnding()) this.duel.onBoardDesync(refresh.error);
  }

  /**
   * The answer to refreshDuel. It holds every move the server sent before it, so what still waits here
   * ends with the old board, and what comes later plays on the new one.
   */
  private async takeRefresh(gameState: YGOServerGameStateData): Promise<void> {
    if (!this.refresh) return; // given up
    // The result is about to show: this board stays.
    if (this.duel.commands.isEnding()) {
      clearTimeout(this.refresh.timer);
      this.refresh = null;
      return;
    }
    // The start of the duel is long past.
    const moves = gameState.commands.filter(({ type }) => type !== "ygo:replay:start");
    let played: Promise<void>[] = [];
    const rebuilt = this.duel.rebuild(gameState, () => {
      this.duel.commands.drainFailed = false;
      this.playedIds.clear();
      this.lastCommandId = -1;
      played = moves.map((move) => this.processServerCommand("server:exec", move));
    });
    const failed = !rebuilt || this.duel.commands.drainFailed;
    const threw = await Promise.all(played).then(() => false, () => true);
    if (failed || threw) return this.giveUpRefresh();
    clearTimeout(this.refresh?.timer);
    this.refresh = null;
    this.refreshFailed = false;
    for (const id of this.movesAskedFor) if (this.duel.ygo.commands.indexOfById(id) !== -1) this.movesAskedFor.delete(id);
    this.outOfSyncResynced = false;
    this.duel.onBoardResynced();
    this.duel.events.dispatch("assist-refresh", {});
  }

  private replayRequests: { resolve: (replay: YGOReplayData) => void, reject: (error: Error) => void, timer: ReturnType<typeof setTimeout> }[] = [];

  public getActivePlayer(): number {
    if (this.duel.ygo.options.controlTogglePriority === false) {
      return this.duel.perspective.playerIndex;
    }
    return this.duel.getActivePlayer();
  }

  public ygo = {
    exec: ({ command }: { command: Command | string }) => {
      const serverCommand = typeof command === "string" ? JSON.parse(command) : command.toJSON();

      // If the player does anything while keep-going is active, cancel it first
      if (this.duel.continuousAccept && serverCommand.type !== "PlayerRemoteActionCommand") {
        this.duel.continuousAccept = false;
        this.duel.events.dispatch("render-ui");
        this.ygo.sendPlayerAction({ action: YGOPlayerRemoteActions.CancelContinuousOK });
      }

      const currentCommandId = this.duel.ygo.peek()?.commandId;
      this.client.send("server:exec", {
        type: "ygo:commands:exec",
        data: { currentCommandId, command: serverCommand },
      });
    },
    setPlayerPriority: (player: number) => {
      if (!this.duel.ygo.options.controlTogglePriority) player = this.duel.perspective.playerIndex;

      if (this.duel.getActivePlayer() !== player) {
        this.ygo.exec({ command: new YGOCommands.PlayerPriorityCommand({ player }) });
      }
    },
    setPlayerRemoteAction: (data: { player: number, action: YGOPlayerRemoteActions, data?: unknown }) => {

      let message = "";
      const playerName = this.duel.ygo.getField(data.player).player.name;

      switch (data.action) {
        // Pass / OK: shown on the board (the action sprite, YGODuelScene), not as a chat line —
        // each press posted one ("says Ok"), about 20 in a duel.
        case YGOPlayerRemoteActions.OK:
          break;
        case YGOPlayerRemoteActions.ContinuousOK:
          message = playerName + " says \"Keep going\"";
          break;
        case YGOPlayerRemoteActions.CancelContinuousOK:
          message = playerName + " turned off \"Keep going\"";
          break;
        case YGOPlayerRemoteActions.Thinking:
          message = playerName + " says \"Thinking\"";
          break;
        case YGOPlayerRemoteActions.WAIT:
          message = playerName + " says \"Wait\"";
          break;
        case YGOPlayerRemoteActions.RevealExtraDeck: {
          const sourcePlayer = payloadPlayer(data.data, "sourcePlayer");
          if (sourcePlayer !== undefined) {
            message = playerName + " revealed their Extra Deck";
            this.duel.events.dispatch("set-ui-menu", {
              group: "game-overlay",
              type: "extra-deck",
              data: { player: sourcePlayer, extraDeck: this.duel.fields[sourcePlayer].extraDeck },
            });
          }
          break;
        }
        case YGOPlayerRemoteActions.PickExtraDeckCard: {
          const targetPlayer = payloadPlayer(data.data, "targetPlayer");
          if (targetPlayer !== undefined) {
            if (this.duel.perspective.isPlayerPOV(targetPlayer)) {
              message = "Choose a card from your Extra Deck";
              this.duel.events.dispatch("set-ui-menu", {
                group: "game-overlay",
                type: "extra-deck",
                data: { player: targetPlayer, extraDeck: this.duel.fields[targetPlayer].extraDeck },
              });
            } else {
              const targetName = this.duel.ygo.getField(targetPlayer).player.name;
              message = `${targetName} must choose a card from their Extra Deck`;
            }
          }
          break;
        }
      }

      if (!message) return;

      this.duel.events.dispatch("system-chat-message", {
        ...data,
        message
      });
    },
    sendPlayerAction: ({ action, data }: { action: YGOPlayerRemoteActions, data?: unknown }) => {

      if (action !== YGOPlayerRemoteActions.CancelContinuousOK) {
        if (Date.now() < this.nextPlayerActionCooldown) return;
        this.nextPlayerActionCooldown = Date.now() + 1000;
      }

      this.ygo.exec({
        command: new YGOCommands.PlayerRemoteActionCommand({
          player: this.getActivePlayer(),
          action,
          data
        })
      })
    }
  };

  /** Undo / redo / goto: not between two people with hidden information (the server refuses them). */
  private timelineAllowed() {
    // A replay's timeline is the viewer's own (its options carry the room's hiddenInfo).
    if (this.duel.config?.gameMode === "REPLAY") return true;
    return timelineAllowed(this.duel.ygo?.options as Record<string, unknown> | undefined);
  }

  /** When this player asked for the undo the server has yet to answer (0: none). */
  public undoAskedAt = 0;

  public controls = {
    play: () => {
      if (!this.timelineAllowed()) return;
      const currentCommandId = this.duel.ygo.peek()?.commandId ?? -1;
      this.client.send("server:exec", { type: "ygo:commands:play", data: { currentCommandId } } satisfies YGOServerCommandRequest)
    },
    pause: () => {
      const currentCommandId = this.duel.ygo.peek()?.commandId ?? -1;
      this.client.send("server:exec", { type: "ygo:commands:pause", data: { currentCommandId } } satisfies YGOServerCommandRequest)
    },
    nextCommand: () => {
      if (!this.timelineAllowed()) return;
      if (this.duel.commands.isPlaying()) return;
      if (!this.duel.ygo.hasNextCommand()) return;
      const currentCommandId = this.duel.ygo.peek()?.commandId ?? -1;
      this.client.send("server:exec", { type: "ygo:commands:next", data: { currentCommandId } } satisfies YGOServerCommandRequest)
    },
    previousCommand: () => {
      if (!this.timelineAllowed()) return;
      if (!this.duel.ygo.hasPrevCommand()) return;
      this.undoAskedAt = Date.now();
      const currentCommandId = this.duel.ygo.peek()?.commandId ?? -1;
      this.client.send("server:exec", { type: "ygo:commands:previous", data: { currentCommandId } } satisfies YGOServerCommandRequest)
    },
    goToCommand: (command: Command | number) => {
      if (!this.timelineAllowed()) return;
      const commandId = typeof command === "object" ? command.commandId : command;
      if (!Number.isInteger(commandId)) return;
      this.client.send("server:exec", { type: "ygo:commands:goto_command", data: { commandId } } satisfies YGOServerCommandRequest)
    }
  }

  public chat = {
    send: (message: string) => {
      this.client.send("client:chat", { message })
    }
  }

  private registerClientEvents() {
    this.client.onMessage((eventName, data) => {
      this.processServerCommand(eventName, data);
    })

    this.client.onDisconnect(() => {
      this.onConnectionDropped();

    })
  }

  public async processServerCommand(eventName: string, data: unknown) {
    // Render on demand: a server message (a move, an undo, a reconnect's state) can change the board.
    this.duel.requestRender?.(`server:${eventName}`);
    // puzzle:state, duel:preferences, duel:deck:* (room-events.ts).
    const roomEvent = roomEventFor(eventName, data, this.room.id());
    if (roomEvent) {
      this.duel.events.dispatch(roomEvent, data);
      return;
    }
    const message = (data ?? undefined) as ServerMessageFields | undefined;

    // Not up yet: kept for playEarly. (The moves of the state itself play right away, in its recover.)
    if (eventName === "server:exec" && this.duel.started === false && !this.duel.commands.isRecovering()) {
      this.early.push({ payload: data, boardBuilt: this.duel.boardBuilt });
      return;
    }

    // Undo, redo, play, jump and pause wait for the missed moves too: each starts from a move of the duel.
    if (eventName === "server:exec" && this.resync && (isStep(data) || isPause(data))) {
      this.hold(data);
      return;
    }

    if (eventName === "server:exec" && isStep(data)) {
      // After the move is queued below.
      if (!this.duel.rebuilding) this.timers.setTimeout(() => this.onTimelineMoved(), 1);
    }

    // Private duels: the server refused a command (e.g. acting on the other
    // player's hidden cards — ygo-core YGOGameServer.acceptPlayerCommand).
    if (eventName === "server:exec-rejected") {
      const reason = typeof message?.reason === "string" && message.reason ? message.reason : "That action isn't allowed";
      if (reason === OUT_OF_SYNC_REASON) {
        // Not a rule: this board isn't the server's (item 107). Say so, and offer the board
        // resync (YGODuel.onBoardDesync, its "Reload the duel" notice) once per duel.
        this.duel.events.dispatch("system-chat-message", { message: reason });
        if (!this.outOfSyncResynced) {
          this.outOfSyncResynced = true;
          this.duel.onBoardDesync?.(new Error(reason));
        }
        return;
      }
      this.duel.events.dispatch("system-chat-message", { message: `Not allowed: ${reason}` });
      return;
    }

    if (eventName === "server:replay") {
      const requests = this.replayRequests;
      this.replayRequests = [];
      requests.forEach(({ resolve, reject, timer }) => {
        clearTimeout(timer);
        if (message?.replay) resolve(message.replay);
        else reject(new Error(typeof message?.error === "string" && message.error ? message.error : "Replay not available"));
      });
      return;
    }

    if (eventName === "server:game-state" && this.refreshAsked) return this.takeRefresh(data as YGOServerGameStateData);

    if (eventName === "server:game-state") {
      const gameState = data as YGOServerGameStateData;
      this.early = []; // the state has all that came before it: an undo would play twice
      await this.duel.createYGO(gameState);

      if (gameState.commands.length > 0) {
        // Always ends the recover, even if a command can't apply (item 25d).
        inRecover(this.duel, () => {
          gameState.commands.forEach(command => {
            this.processServerCommand("server:exec", command);
          });
        });
        // The opening hand is known now: its textures go ahead of the rest of the board's.
        this.duel.preloadOpeningHand();

        this.timers.setTimeout(() => {
          this.duel.updateField();
        });
      }
    }

    if (eventName === "server:exec") {
      const payload = data as YGOCommandPayload;
      if (payload.type !== "ygo:replay:start") this.stepsReceived++;
      if (payload.type === "ygo:commands:exec") {
        this.movesReceived++;
        // Held until the resume after a reconnect is answered (see resync).
        if (this.resync) {
          this.hold(payload);
          return;
        }
        if (this.playedIds.has(commandIdOf(payload))) return;
        const eventData = payload.data;
        // Hidden information: data of the opponent's cards this command reveals.
        if (eventData.cards) this.duel.ygo.state.registerCardData(eventData.cards);
        if (typeof eventData.command.commandId === "number") {
          this.playedIds.add(eventData.command.commandId);
          if (eventData.command.commandId > this.lastCommandId) this.lastCommandId = eventData.command.commandId;
        }
        const command = new JSONCommand({ type: eventData.command.type, data: eventData.command.data });
        command.commandId = eventData.command.commandId;
        command.timestamp = eventData.command.timestamp;
        // Bot duels: the bot's activation gets a spotlight when it plays.
        if (!this.duel.commands.isRecovering()) markBotActivation(this.duel, eventData.command);
        this.duel.commands.exec(new Exec(this.duel, command));
      } else if (payload.type === "ygo:commands:previous") {
        const commandId = payload.data.commandId;
        this.duel.commands.previousCommand({ commandId });
      } else if (payload.type === "ygo:commands:next") {
        const commandId = payload.data.commandId;
        this.duel.commands.nextCommand({ commandId });
      } else if (payload.type === "ygo:commands:play") {
        const commandId = payload.data.commandId;
        this.duel.commands.play({ commandId });
      } else if (payload.type === "ygo:commands:pause") {
        this.duel.commands.pause();
      } else if (payload.type === "ygo:commands:goto_command") {
        const eventData = payload.data;
        this.duel.commands.goToCommand({ commandId: eventData.commandId });
      } else if (payload.type === "ygo:replay:start") {
        this.duel.events.dispatch("update-game-ui-config", { startReplay: true });
        // Among the moves being caught up: the duel started before this page, and undone moves stay undone.
        if (this.duel.commands.isRecovering()) return;
        // Only a duel opened with moves of its own (a saved replay, the editor) has some to play, and
        // only as long as nobody moves it: a move that is undone meanwhile stays undone.
        if (!this.duel.ygo.hasNextCommand()) return;
        const steps = this.stepsReceived;
        this.timers.setTimeout(() => {
          if (steps === this.stepsReceived) this.duel.serverActions.controls.play();
        }, 500)
      }
    }
  }

  public onDestroy() {
    this.timers.clear();
    clearTimeout(this.refresh?.timer);
    this.refresh = null;
    clearTimeout(this.failedMoveTimer);
    this.offReconnect?.();
    this.offReconnect = null;
    this.replayRequests.forEach(({ reject, timer }) => {
      clearTimeout(timer);
      reject(new Error("Duel closed"));
    });
    this.replayRequests = [];
  }

  /** The server moved the duel's timeline (undo / redo / a timeline jump):
   * in a bot duel its rules engine was rebuilt to that point, so the
   * assisted panel asks it again for the options there. */
  private onTimelineMoved() {
    this.undoAskedAt = 0;
    this.duel.events.dispatch("assist-refresh", {});
  }
}