import * as THREE from "three";
import { isEngineRoom } from "../domain/chain-mode";
import { activatedEffectRanges, activatedEffectText } from "../domain/activated-effect";
import { applyActivationOption, readActivationOption } from "../domain/activation-option";
import { storedChainStops } from "../ui/menus/duel-preferences";
import { globalUniforms, YGOPlayerCore } from "./YGOPlayerCore";
import { FrameSampler } from "./perf-monitor";
import { YGODuelState, YGOUiElement } from "../types";
import { YGOCore, YGOReplayData, YGOServerGameStateData, YGOGameUtils, YGOClientType, YGOCommandScope, YGOCommands, YGODuelEvents, YGOPlayerRemoteActions } from "ygo-core";
import { YGOEntity } from "./YGOEntity";
import { GameController } from "../game/GameController";
import { EventBus } from "../scripts/event-bus";
import type { YGODuelUIEvents } from "./YGODuelUIEvents";
import { YGOMouseEvents } from "./components/YGOMouseEvents";
import { YGOHandDrag } from "./components/YGOHandDrag";
import { createFields } from "../scripts/ygo-utils";
import { PlayerField } from "../game/PlayerField";
import { GameCardHand } from "../game/GameCardHand";
import { ActionCardSelection } from "../actions/ActionSelectCard";
import { YGOActionManager } from "./components/YGOAction";
import { ActionCardHandMenu } from "../actions/ActionCardHandMenu";
import { ActionCardZoneMenu } from "../actions/ActionCardZoneMenu";
import { YGOTaskController } from "./components/tasks/YGOTaskController";
import { GameCard } from "../game/GameCard";
import { YGOCommandsController } from "./components/commands-controller/YGOCommandsController";
import { YGOAssets } from "./YGOAssets";
import { YGOGameActions } from "./YGOGameActions";
import { YGODuelScene } from "./YGODuelScene";
import { YGOConfig } from "./YGOConfig";
import { Command } from "ygo-core";
import { YGOMapClick } from "./YGOMapClick";
import { YGOGameFieldStatsComponent } from "../game/YGOGameFieldStatsComponent";
import { YGOSoundController } from "./YGOSoundController";
import { bindBattleSfx } from "./sfx/battle-sfx-hooks";
import { animationsReducedBySetting, setReducedAnimations } from "../duel-events/utils/battle-fx";
import { animationsReduced, isSlimMode, shouldDrawFrame } from "./slim-mode";
import { bindInputRequests, bindRenderRequests, RenderScheduler, renderMode, type RenderMode } from "./render-on-demand";
import { YGOPlayerSettingsAdapter } from "./YGOPlayerSettings";
import { fieldTheme } from "./field-themes";
import { recolorModel } from "./field-theme-scene";
import { HotKeyManager } from "../scripts/hotkey-manager";
import { focusAnswersSpace } from "../scripts/utils";
import { SETTINGS_MODAL_TYPE } from "../domain/settings-modal";
import { BattlePhaseController } from "../actions/BattlePhaseController";
import { ActionAttackSelection } from "../actions/ActionAttackSelection";
import { YGOClient, type CardData } from "ygo-core";
import { PromiseTask } from "../scripts/promise-task";
import { YGOServerActions } from "./YGOServerActions";
import { YGOPerspective, setActivePerspective } from "./YGOPerspective";
import { buildCorePlayers, collectCardIds, fetchCardsInto, resolveLocalPlayer, resolvePlayerPOV } from "./duel-setup";
import { YGOAssistController } from "./YGOAssistController";
import { YGOCoachController } from "./YGOCoachController";
import { YGOPlayerLogger } from "./YGOPlayerLogger";
import { handleBoardDesync } from "../domain/board-desync";
import { inRecover } from "./components/commands-controller/recover";
import { canDriveTurn, endTurn, goToNextPhase } from "../domain/phase-navigation";
import { keepChatBeforeItsPass } from "./chat-pass-order";
import type { YGOEndGameInfo } from "../domain/end-game";
import type { YGOAssistActions } from "../types";
import { currentCardImageEnvironment, prefersSmallCardImages, resolveCardImageMode, smallImageFitsLists, smallImageIsEnough } from "./card-images";

/** YGOActionManager's resting action: nothing is open. */
const IDLE_ACTION_NAME = "IDLE";

declare global {
  interface Window {
    /** The live duel, for debugging from the console. */
    YGODuel?: YGODuel;
  }
}

export class YGODuel {
  public ygo!: InstanceType<typeof YGOCore>;
  public client: YGOClient;
  public state: YGODuelState;
  public core: YGOPlayerCore;
  public assets: YGOAssets;
  /** Settles once the icons sheet's and the card back's addresses are known (WebP or PNG). */
  private uiImagesReady!: Promise<void>;
  private uiImages?: { cardIcons: string; cardBack: string };
  /** Who plays/watches this duel and whose side is at the bottom — per duel, set in createYGO. */
  public readonly perspective = new YGOPerspective();
  public soundController = new YGOSoundController();
  public fields: PlayerField[];
  public fieldStats!: YGOGameFieldStatsComponent;
  public camera: THREE.PerspectiveCamera;
  public entities: YGOEntity[];
  public events: EventBus<YGODuelUIEvents>;
  public actionManager: YGOActionManager;
  public gameActions: YGOGameActions;
  public serverActions: YGOServerActions;
  /** Set by YGOPlayerComponentImpl.bind() for connectToServer() only — see
   * YGOPlayerConnectToServerProps. undefined for editor/replay (no judge/
   * adapter to query) and for any player who never enabled assisted mode. */
  public assist?: YGOAssistActions;
  /** Assisted Mode: the engine's current options (card menus route a
   * matching move through it), the Space handler and the hand-card pick —
   * see YGOAssistController. */
  public assistController: YGOAssistController = new YGOAssistController(this);
  /** Duel Coach (bot / solo duels, assist.coach): on/off, deck stats, previews and the turn suggestion. */
  public coachController: YGOCoachController = new YGOCoachController(() => this.assist?.coach);
  public gameController: GameController;
  public mouseEvents: YGOMouseEvents;
  /** Drag and drop from the hand (Assisted Mode installs what a drop means). */
  public handDrag: YGOHandDrag;
  public tasks: YGOTaskController;
  public commands: YGOCommandsController;
  public deltaTime: number = 0;
  public config: YGOConfig;
  public duelScene: YGODuelScene;
  public settings: YGOPlayerSettingsAdapter;
  public logger: YGOPlayerLogger;
  public globalHotKeysManager: HotKeyManager;
  public isGameActive: boolean;
  public continuousAccept: boolean = false;
  /** The card detail opened from the activation banner / a duel log row is up (ui/detail-thinking.ts): a held OK waits. */
  public detailThinking = false;
  /** The server no longer has this duel (a reconnect found it gone): no move is sent, locally or to the server. */
  public connectionLost = false;
  /** Assisted Mode server duels: the Chain stops setting (ui/menus/duel-preferences.ts),
   * so the OK button can show and change it. Null elsewhere. */
  public chainStops: { value: "auto" | "always" | "bluff" | "off"; set(value: "auto" | "always" | "bluff" | "off"): void } | null = null;
  /**
   * Assisted Mode: the player switched to Manual attacks (the settings). Off, every attack is the
   * engine's (domain/assisted-attacks.ts); on, the free-form attack is theirs again. Never
   * remembered: each duel starts with it off.
   */
  public manualAttacks = false;
  /** The "Your turn" hint banner is up (ui/menus/use-turn-hint.ts): the first-duel tips wait for it. */
  public turnHintShowing = false;
  /** The board and the UI are up (startDuel). Until then the server's moves wait (YGOServerActions.early). */
  public started = false;
  /** The board is built (load); the UI comes next. */
  public boardBuilt = false;
  /** What the host said of the end (updateEndGame): the end-of-duel overlay reads it. */
  public endGameInfo: YGOEndGameInfo = {};
  /** Surrender was pressed on this client (duel-actions admitDefeat). */
  public surrendered = false;
  /** The host showed the result itself (showEndGame): a defeat that plays later does not open it again. */
  public endShownByHost = false;
  private loadingTask: PromiseTask;

  constructor({
    canvas,
    client,
    config,
  }: {
    client: YGOClient,
    canvas: HTMLCanvasElement;
    config: YGOConfig;
  }) {
    this.state = YGODuelState.EDITOR;
    this.client = client;
    this.config = config;
    this.settings = new YGOPlayerSettingsAdapter();
    this.logger = new YGOPlayerLogger(config.onError);

    this.core = new YGOPlayerCore({ canvas });
    this.core.timeScale = this.settings.getGameSpeed();
    this.renderModeValue = renderMode();
    bindInputRequests(canvas, (reason) => this.requestRender(reason));
    this.core.events.on("resize", () => this.requestRender("resize"));
    this.settings.events.on("onSettingsChanged", () => {
      this.requestRender("settings");
    });
    this.frameSampler.observeLongTasks();
    this.core.renderer.setAnimationLoop(this.update.bind(this));
    this.camera = this.core.camera;
    this.entities = [];
    this.fields = [];
    this.duelScene = new YGODuelScene(this);
    this.gameController = new GameController(this);
    this.actionManager = new YGOActionManager(this.logger);
    this.serverActions = new YGOServerActions(this, this.client);
    this.tasks = new YGOTaskController(this);
    this.commands = new YGOCommandsController(this);
    this.soundController = new YGOSoundController(this.logger);
    this.mouseEvents = new YGOMouseEvents(this);
    this.handDrag = new YGOHandDrag(this);
    this.assets = new YGOAssets(this);
    const imageMode = resolveCardImageMode(config.cardImages);
    this.assets.smallCardImages = prefersSmallCardImages(imageMode, currentCardImageEnvironment());
    // For the tallest the window can get on this screen: resizing or zooming it there never changes the files.
    const smallIsEnough = () => smallImageIsEnough({
      height: window.screen?.height || canvas.height, fov: this.core.camera.fov, pixelRatio: window.devicePixelRatio,
    });
    this.assets.smallMainDeckImages = imageMode === "auto" && smallIsEnough();
    // Moved to a taller screen: full files for the cards drawn from now on. Never back.
    this.core.events.on("resize", () => { if (!smallIsEnough()) this.assets.smallMainDeckImages = false; });
    this.assets.smallListImages = smallImageFitsLists(imageMode, window.devicePixelRatio);
    // The card back is on every pile and the opponent's hand, the icons sheet is the field stats' source:
    // start both before anything else (the WebP when the CDN has it, else the PNG).
    this.uiImagesReady = Promise.all([this.pickUiImage("/images/ui/card_icons"), this.pickUiImage("/images/card_back")])
      .then(([cardIcons, cardBack]) => { this.uiImages = { cardIcons, cardBack }; });
    this.events = new EventBus();
    // Render on demand: the duel's UI events ask for frames (core/render-on-demand.ts).
    bindRenderRequests(this.events as never, (reason) => this.requestRender(reason));
    // The card detail from the banner / log: a held OK waits while it's open, and
    // passes on close if the priority is still ours (no game yet: nothing to pass).
    this.events.on("card-detail-thinking", ({ open }) => {
      this.detailThinking = !!open;
      if (!open && this.ygo) this.autoPassHeldPriority();
    });
    // The option an activation chose, after its Activate: its log, the duel log rows,
    // the banner and the card detail move to the chosen "●" line.
    this.events.on("activation-option", (data) => this.onActivationOption(data));
    this.isGameActive = true;
    this.globalHotKeysManager = this.createShortcuts();

    this.gameController.addComponent("mouse_events", this.mouseEvents);
    this.gameController.addComponent("sound_controller", this.soundController);
    this.gameController.addComponent("tasks", this.tasks);
    this.gameController.addComponent("commands", this.commands);
    this.gameController.addComponent("actions_manager", this.actionManager);
    this.gameController.addComponent("action_card_selection", new ActionCardSelection({ duel: this }));
    this.gameController.addComponent("attack_selection_action", new ActionAttackSelection(this));
    this.gameController.addComponent("map-click-zone", new YGOMapClick(this));
    this.gameController.addComponent("hand_drag", this.handDrag);
    this.gameController.addComponent("server_actions", this.serverActions);
    this.actionManager.actions.set("card-hand-menu", new ActionCardHandMenu(this));
    this.actionManager.actions.set("card-zone-menu", new ActionCardZoneMenu(this));
    this.gameActions = new YGOGameActions(this);
    this.loadingTask = new PromiseTask();
    this.loadingTask.registerTask(); // create ygo Task
    this.loadingTask.registerTask(); // loading assets task

    this.soundController.addLayer({ name: "GAME", volume: this.settings.getGameVolume() });
    this.soundController.addLayer({ name: "GAME_MUSIC", volume: this.settings.getMusicVolume(), useTimeScale: false });

    this.setupVars();

    this.core.events.on("on-timescale-change", (timeScale: number) => this.soundController.setTimeScale(timeScale));

    window.YGODuel = this;

    this.serverActions.server.getGameState();
  }

  public async createYGO(gameState: YGOServerGameStateData) {
    const { ids, revealedCards, cardsData } = collectCardIds(gameState);
    await fetchCardsInto(cardsData, ids, {
      fetchCardsById: this.config.actions?.fetchCardsById?.bind(this.config.actions),
      apiUrl: this.config.apiUrl,
      onError: (error) => this.logger.error("YGODuel.createYGO", "could not download the duel's card data", error),
    });
    this.buildYGO(gameState, cardsData, revealedCards);
    this.openYGO(gameState);
  }

  /** This page's copy of the duel, before its first move. */
  private buildYGO(gameState: YGOServerGameStateData, cardsData: Map<number, CardData>, revealedCards: CardData[]) {
    const players = buildCorePlayers(gameState, cardsData);
    const props = gameState.ygoCoreProps;
    const options = props.options || {};
    options.shuffleDecks = false;

    this.ygo = new YGOCore({
      players,
      cdnUrl: this.config.cdnUrl,
      commands: props.commands,
      options,
      cardPool: revealedCards,
    })
    // An "ok" in the chat passes priority, but only on the server, which sends the pass as a move of
    // its own. This copy of the duel would pass a second time when the chat line comes.
    this.ygo.events.clear("chat-parse-message");

    this.bindCoreEvents();
  }

  /** Who looks at it from where, and what they may see. */
  private openYGO(gameState: YGOServerGameStateData) {
    const { playerIndex, otherPlayerIndex } = resolveLocalPlayer(gameState, this.client.username, this.client.type);
    this.perspective.set({
      playerIndex,
      otherPlayerIndex,
      playerPOV: resolvePlayerPOV(this.ygo.options.playerPOV, playerIndex),
    });
    setActivePerspective(this.perspective);

    const cardsAreVisible = (this.client.type === YGOClientType.PLAYER && this.ygo.options.viewOpponentCards)
      || (this.client.type === YGOClientType.SPECTATOR && this.ygo.options.spectatorViewCards);

    this.config.options.showCards = cardsAreVisible;
    this.config.autoChangePlayer = cardsAreVisible;

    this.bindGameActionEvents();
    this.preloadOpeningHand();

    this.loadingTask.completeTask();
  }

  /** The duel is being built again: what plays then happened before, so nobody is told again. */
  public rebuilding = false;

  /**
   * The duel again from the server's full state (YGOServerActions.refreshDuel), as a loaded page builds
   * it: `play` plays its moves. Everyone who listens to the old copy then listens to the new one. False
   * when it can't be built from the cards this page knows; the board then stays as it is.
   */
  public rebuild(gameState: YGOServerGameStateData, play: () => void): boolean {
    const { ids, revealedCards, cardsData } = collectCardIds(gameState);
    for (const id of ids) {
      const card = this.ygo.state.getCardData(id);
      if (!card) return false;
      cardsData.set(id, card);
    }

    const priorityBefore = this.ygo.state.turnPriority;
    this.skipping = { priorityMoved: false };
    const ok = inRecover(this, () => {
      const old = this.ygo;
      const { turn, phase, turnPriority } = old.state;
      const keepGoing = this.continuousAccept;
      this.rebuilding = true;
      try {
        this.buildYGO(gameState, cardsData, revealedCards);
        this.ygo.events.clear("chat-parse-message");
        play();
      } finally {
        this.rebuilding = false;
        [old.events, this.ygo.events] = [this.ygo.events, old.events];
        // The old copy's own listener: it would pass priority on the old copy.
        this.ygo.events.clear("chat-parse-message");
      }

      const now = this.ygo.state;
      this.continuousAccept = keepGoing;
      if (now.turn !== turn) this.ygo.events.dispatch("set-duel-turn", { turn: now.turn, turnPlayer: now.turnPlayer, turnPriority: now.turnPriority });
      if (now.phase !== phase) this.ygo.events.dispatch("set-duel-phase", { turn: now.turn, phase: now.phase, turnPlayer: now.turnPlayer });
      if (now.turnPriority !== turnPriority) this.ygo.events.dispatch("set-duel-turn-priority", { turnPriority: now.turnPriority });
    });
    this.skipping = null;

    this.clearActions();
    this.events.dispatch("logs-updated", this.ygo.duelLog.logs);
    this.commands.processNextCommand(); // nothing waits: draws the board
    if (this.ygo.state.turnPriority !== priorityBefore) this.autoPassHeldPriority();
    return ok;
  }

  /** The card back: card_back.webp when the CDN has it, else card_back.png (see pickUiImage). */
  public cardBackUrl() {
    return this.uiImages?.cardBack ?? this.createCdnUrl("/images/card_back.png");
  }

  /** The icons sheet: card_icons.webp when the CDN has it, else card_icons.png. */
  public cardIconsUrl() {
    return this.uiImages?.cardIcons ?? this.createCdnUrl("/images/ui/card_icons.png");
  }

  /**
   * `<stem>.webp` if it loads, else `<stem>.png`. The WebP files are about a quarter of the PNG
   * size, so the player and the CDN can ship in any order: a CDN without them answers 404 here.
   */
  private async pickUiImage(stem: string): Promise<string> {
    const webp = this.createCdnUrl(`${stem}.webp`);
    try {
      await this.assets.loadImage(webp);
      return webp;
    } catch {
      const png = this.createCdnUrl(`${stem}.png`);
      this.assets.getTexture(png); // start the fallback now
      return png;
    }
  }

  /**
   * Start the local player's hand textures as soon as the duel's state is known (server:game-state
   * and its commands), before the board is built and asks for every other card, so the opening
   * hand shows first. Textures are cached per url, so calling it again costs nothing.
   */
  public preloadOpeningHand() {
    const playerIndex = this.perspective.playerIndex >= 0 ? this.perspective.playerIndex : 0;
    const hand = this.ygo?.state?.fields?.[playerIndex]?.hand ?? [];
    for (const card of hand) {
      if (card?.images?.small_url) this.assets.getCardTexture(card);
    }
  }

  private onActivationOption(data: unknown) {
    const option = readActivationOption(data);
    const logs = this.ygo?.duelLog?.logs;
    if (!option || !logs) return;
    const log = applyActivationOption(logs, option);
    if (!log || typeof log.id !== "number") return;
    const card = this.ygo.state.getCardData(log.id);
    this.events.dispatch("card-activation-updated", {
      commandId: option.commandId,
      desc: activatedEffectText(card, log as never),
      highlight: activatedEffectRanges(card, log as never),
    });
    this.events.dispatch("logs-updated", logs);
  }

  /** The YGOCore events the duel reacts to: logs, turn and priority changes, remote actions. */
  private bindCoreEvents() {
    this.ygo.events.on("new-log", (evenlLog) => {
      if (this.commands.isRecovering()) return;

      this.events.dispatch("render-ui");
      this.commands.processYGOLog(evenlLog);
    });

    this.ygo.events.on("command-executed", ({ command }) => keepChatBeforeItsPass(this.ygo, command));

    this.ygo.events.on("update-logs", (data) => {
      this.events.dispatch("logs-updated", data);
    });

    this.ygo.events.on("set-duel-turn", () => {
      this.continuousAccept = false;
      this.events.dispatch("render-ui");
    });

    this.ygo.events.on("set-duel-turn-priority", () => {
      this.events.dispatch("render-ui");
      if (this.skipping) this.skipping.priorityMoved = true;
      else if (this.commands.isRecovering()) this.priorityMovedCatchingUp = true;
      else this.autoPassHeldPriority();
    });

    this.ygo.events.on("player-remote-action", remoteData => {
      if (this.rebuilding) return;
      this.serverActions.ygo.setPlayerRemoteAction(remoteData);
    })
  }

  private priorityMovedCatchingUp = false;

  /** A load, an undo or a jump is done: one pass for where the duel stands, not one for each priority that went by. */
  public onCaughtUp() {
    if (!this.priorityMovedCatchingUp) return;
    this.priorityMovedCatchingUp = false;
    this.autoPassHeldPriority();
  }

  private skipping: { priorityMoved: boolean } | null = null;

  /** Shows the board as it is now: what waits is caught up at once (YGOCommandsController.skipToNow). */
  public skipToNow() {
    const skipping = this.skipping = { priorityMoved: false };
    try {
      this.commands.skipToNow();
    } finally {
      this.skipping = null;
    }
    // One pass for where the duel stands, not one for each priority that went by.
    if (skipping.priorityMoved) this.autoPassHeldPriority();
  }

  /**
   * Holding OK, or chain stops Off in a manual duel against someone (no engine to pass for
   * them): pass on. Not in solo, where passing only hands priority to your other side. Not
   * while the player is reading a card's detail opened from an activation (detailThinking).
   */
  private autoPassHeldPriority() {
    if (this.detailThinking) return;
    const manualAutoPass = !isEngineRoom(this.ygo.options) && !this.ygo.options.controlOpponentCards
      && this.client?.type === YGOClientType.PLAYER && storedChainStops() === "off";
    if (this.continuousAccept || manualAutoPass) {
      const localPlayer = this.perspective.playerIndex;
      if (localPlayer >= 0 && this.ygo.state.turnPriority === localPlayer) {
        this.passPriority();
      }
    }
  }

  private bindGameActionEvents() {
    this.events.on("enable-game-actions", () => {
      if (!this.isGameActive) return;
      this.actionManager.actionsEnabled = true;
    });

    this.events.on("disable-game-actions", () => {
      this.actionManager.clearAction();
      this.actionManager.actionsEnabled = false;
    });
  }

  public async load() {
    try {
      // The field's look (core/field-themes.ts): its table model, if any.
      const theme = fieldTheme(this.settings.getFieldTheme());
      const tableUrl = theme.model ? `${this.config.cdnUrl}/models/${theme.model}.glb` : null;
      await this.loadAssets(tableUrl);

      this.loadingTask.completeTask();

      await this.loadingTask.wait(); // wait for server events and download cards

      this.buildBoard(theme, tableUrl);
      this.bindSettingsEvents();

      this.core.updateCamera();

      this.updateField();

      this.boardBuilt = true;
      this.serverActions.server.setClientReady();
    } catch (error) {
      this.logger.error("YGODuel", "load failed:", error);
    }
  }

  /** The models, UI images and sounds every duel needs, plus the theme's table model. */
  private loadAssets(tableUrl: string | null) {
    const required = Promise.all([
      this.assets.loadGLTF(`${this.config.cdnUrl}/models/field.glb`),
      ...(tableUrl ? [this.assets.loadGLTF(tableUrl)] : []),
      this.assets.loadGLTF(`${this.config.cdnUrl}/models/destroy_effect.glb`),
      this.assets.loadGLTF(`${this.config.cdnUrl}/models/field_objects.glb`),
      // The icons sheet loads once its address (WebP or PNG) is known.
      Promise.resolve(this.uiImagesReady).then(() => this.assets.loadImage(this.cardIconsUrl())).catch(() => { }),
      this.assets.loadImages(
        `${this.config.cdnUrl}/images/ui/ic_stars128.png`,
        `${this.config.cdnUrl}/images/ui/ic_rank128.png`,
        `${this.config.cdnUrl}/images/ui/ic_link128.png`,
        `${this.config.cdnUrl}/images/ui/turn_player_1.png`,
        `${this.config.cdnUrl}/images/ui/turn_player_2.png`,
        `${this.config.cdnUrl}/images/ui/ic_xyz_materials128.png`,
        `${this.config.cdnUrl}/images/sprites/atlas_1.png`,
      ),
    ]);
    // Warm-up only (a sound not yet loaded is created when first played): the board never waits for
    // it, because a sound that never answers (some phones) held the board back about a second.
    void this.soundController.loadSounds(
      this.createCdnUrl("/sounds/card-place-1.ogg"),
      this.createCdnUrl("/sounds/card-place-2.ogg"),
      this.createCdnUrl("/sounds/card-place-3.ogg")
    ).catch(() => { });
    return required;
  }

  /** The zones, the field scene, the music and the board's selection/battle components. */
  private buildBoard(theme: ReturnType<typeof fieldTheme>, tableUrl: string | null) {
    const fieldModel = this.assets.models.get(`${this.config.cdnUrl}/models/field.glb`)!;
    const gameFieldScene = tableUrl ? this.assets.models.get(tableUrl) ?? null : null;
    if (gameFieldScene && theme.recolor) recolorModel(gameFieldScene.scene, theme.recolor);
    this.fields = createFields({ duel: this, fieldModel: fieldModel.scene });
    this.fieldStats = new YGOGameFieldStatsComponent(this);
    this.entities.push(this.gameController);
    this.duelScene.createFields({ gameField: (gameFieldScene?.scene ?? null) as unknown as THREE.Scene | null, theme }); // a GLTF root Group, used as the field scene
    this.duelScene.createGameMusic();
    const timerSeconds = this.config.options?.duelTimerSeconds;
    if (timerSeconds && timerSeconds > 0) this.duelScene.timer.startCountDown(timerSeconds);
    // Bot duels: the field timer runs from the start (the duel's elapsed time), as on a real table.
    else if ((this.ygo?.options as { botDuel?: unknown } | undefined)?.botDuel) this.duelScene.timer.startTimer();
    this.gameController.getComponent<ActionCardSelection>("action_card_selection").createCardSelections();
    this.gameController.getComponent<ActionAttackSelection>("attack_selection_action").create();
    this.gameController.addComponent("battle_phase_controller", new BattlePhaseController("battle_phase_controller", this));
    bindBattleSfx(this); // synthesized attack swing / hit / phase sounds (core/sfx)
  }

  /** Player settings changed mid-duel: transparent cards, volumes, game speed. */
  private bindSettingsEvents() {
    this.settings.events.on("onShowCardWhenPlayedChange", (_, showTransparentCards) => {
      this.fields.forEach(field => {
        field.monsterZone.forEach(zone => {
          zone.getGameCard()?.updateTransparentCardsState(showTransparentCards);
        })
        field.extraMonsterZone.forEach(zone => {
          zone.getGameCard()?.updateTransparentCardsState(showTransparentCards);
        })
        field.spellTrapZone.forEach(zone => {
          zone.getGameCard()?.updateTransparentCardsState(showTransparentCards);
        })
      })
    });

    this.settings.events.on("onGameVolumeChange", (_, value) => this.soundController.setLayerVolume("GAME", value));
    this.settings.events.on("onMusicVolumeChange", (_, value) => this.soundController.setLayerVolume("GAME_MUSIC", value));
    this.settings.events.on("onGameSpeedChange", (_, value) => this.core.setTimeScale(value));
    const reduceSetting = () => animationsReduced(this.settings);
    setReducedAnimations(reduceSetting());
    this.applySlimMode();
    this.settings.events.on("onSettingsChanged", () => {
      this.applySlimMode();
      const reduce = reduceSetting();
      if (reduce !== animationsReducedBySetting()) {
        setReducedAnimations(reduce);
        this.events.dispatch("render-ui");
      }
    });
  }

  /**
   * The board is built and the UI listens (YgoDuelApp): what the server sent meanwhile plays now.
   * Before, a move that came while the cards were still downloading threw, and a defeat that
   * played before the UI was up was never shown.
   */
  public startDuel() {
    if (this.started) return;
    this.started = true;
    this.serverActions.playEarly();
    if (this.desyncBeforeStart) this.onBoardDesync(this.desyncBeforeStart);
    this.showEndIfAlreadyOver();
  }

  /** A room opened just as its duel ended: the defeat is in the state it was given, which plays without a screen. */
  private showEndIfAlreadyOver() {
    if (this.config.gameMode === "REPLAY" || !this.serverActions.room.id()) return;
    const last = this.ygo.duelLog?.logs?.at(-1);
    if (last?.type === YGODuelEvents.LogType.AdmitDefeat && typeof last.player === "number") this.showEndGame(last.player);
  }

  /** The duel is over: its result on screen. */
  private endWith(loser: number | null) {
    this.endDuel();
    this.events.dispatch("set-ui-menu", { group: "game-overlay", type: "duel-endgame-overlay", data: { loser } });
  }

  /**
   * The host knows the duel is over and this board has not shown it (a slow device still playing
   * its queue, a defeat that never reached it): the result now. `null`: nobody won.
   */
  public showEndGame(loser: number | null) {
    if (this.endShownByHost) return;
    this.endShownByHost = true;
    this.endWith(loser);
    this.events.dispatch("game-defeat", { player: loser ?? -1 });
  }

  /** What the host knows of the end; an overlay that is up shows it at once. */
  public updateEndGame(info: YGOEndGameInfo) {
    this.endGameInfo = { ...this.endGameInfo, ...info };
    this.events.dispatch("render-ui");
  }

  private boardDesynced = false;
  /** A move the duel was opened with failed: told once the UI is there to show it (startDuel). */
  private desyncBeforeStart: unknown = null;

  /**
   * A timeline move couldn't be applied to this board (core/components/commands-controller/recover.ts):
   * resync it from the server (domain/board-desync.ts). Once per page: the resync reloads it.
   */
  public onBoardDesync(error: unknown) {
    this.logger.error("YGODuel", "board out of sync with the server", error);
    if (this.started === false) {
      this.desyncBeforeStart = error;
      return;
    }
    if (this.boardDesynced) return;
    this.boardDesynced = true;
    const notify = (message: string) => {
      this.events.dispatch("system-chat-message", { message });
      this.events.dispatch("assist-notice", { message });
    };
    let storage: Storage | null = null;
    try { storage = typeof window !== "undefined" ? window.sessionStorage : null; } catch { storage = null; }
    // The notice with a "Reload the duel" button; nothing reloads by itself.
    handleBoardDesync({
      live: this.client?.type === YGOClientType.PLAYER && this.config.gameMode !== "REPLAY" && !!this.assist,
      show: (notice) => {
        this.events.dispatch("system-chat-message", { message: notice.message });
        this.events.dispatch("board-desync", { notice });
      },
      notify,
      reloadDuel: this.config.actions?.reloadDuel,
      reloadPage: () => { if (typeof window !== "undefined") window.location.reload(); },
      now: () => Date.now(),
      storage,
    });
  }

  /** The board was built again from the server's state, every move of it: a notice that shows is no longer true. */
  public onBoardResynced() {
    if (!this.boardDesynced) return;
    this.boardDesynced = false;
    this.events.dispatch("board-desync", { notice: null });
  }

  public updateField() {
    for (let playerIndex = 0; playerIndex < this.fields.length; ++playerIndex) {
      const gameField = this.fields[playerIndex];
      const duelField = this.ygo.state.fields[playerIndex];
      // A reconnect can fire a queued server:exec render before this.ygo.state
      // has been fully rehydrated — state.fields is briefly shorter than
      // this.fields in that window. Skip this tick rather than throw; the
      // next update (moments later, once state catches up) renders correctly.
      if (!duelField) continue;

      for (let i = 0; i < gameField.monsterZone.length; ++i) {
        const cardZone = gameField.monsterZone[i];
        const card = duelField.monsterZone[i];
        cardZone.setCard(card);
      }

      for (let i = 0; i < gameField.spellTrapZone.length; ++i) {
        const cardZone = gameField.spellTrapZone[i];
        const card = duelField.spellTrapZone[i];
        cardZone.setCard(card);
      }

      this.updateHand(playerIndex);
      this.updateExtraDeck(playerIndex);

      const fieldZoneCard = gameField.fieldZone;
      const fieldZoneCardZone = duelField.fieldZone;
      fieldZoneCard.setCard(fieldZoneCardZone);
      fieldZoneCard.updateCard();
    }

    const field0 = this.ygo.state.fields[0];
    const field1 = this.ygo.state.fields[1];
    // this.fields is the client-side render array (populated once load()
    // finishes creating GameFields) — it can still be empty even once
    // ygo.state.fields (server state) exists, on the same reconnect race.
    if (field0 && field1 && this.fields[0] && this.fields[1]) {
      for (let i = 0; i < 2; ++i) {
        const player = field0.extraMonsterZone[i] ? 0 : field1.extraMonsterZone[i] ? 1 : 0;
        const cardFromPlayer = field0.extraMonsterZone[i] ?? field1.extraMonsterZone[i];
        const cardZone = this.fields[player].extraMonsterZone[i];
        cardZone.setCard(cardFromPlayer);
      }
    }

    this.renderField();
    // Same reconnect race as this.fields above — fieldStats is only
    // assigned once load() reaches that point, and a queued server:exec
    // render can fire updateField() before then.
    this.fieldStats?.update();
    this.events.dispatch("render-ui");
  }

  public updateHand(playerIndex: number) {
    const gameField = this.fields[playerIndex];
    const duelField = this.ygo.state.fields[playerIndex];

    // TODO IMPROVE THE LOOPS AND ARRAY CREATIONS
    const hand: Array<GameCardHand | null> = [];

    for (let i = 0; i < duelField.hand.length; ++i) {
      const cardZone = gameField.hand.getCardFromReference(duelField.hand[i]);
      hand[i] = cardZone;
    }

    gameField.hand.cards.forEach((card) => {
      if (card && !hand.includes(card)) {
        card.destroy();
      }
    });

    gameField.hand.cards = [];

    for (let i = 0; i < hand.length; ++i) {
      if (!hand[i]) {
        const card = new GameCardHand({ duel: this, player: playerIndex });
        card.setCard(duelField.hand[i]);
        gameField.hand.cards[i] = card;
      } else {
        gameField.hand.cards[i] = hand[i]!;
      }
      gameField.hand.cards[i].gameObject.visible = true;
      gameField.hand.cards[i].handIndex = i;
    }
  }

  public updateExtraDeck(playerIndex: number) {
    const gameField = this.fields[playerIndex];
    const duelField = this.ygo.state.fields[playerIndex];
    const extraDeck = gameField.extraDeck;
    // Only face-up Pendulum monsters get a face-up GameCard here (non-Pendulum
    // extra deck cards are represented by the face-down pile instead) —
    // built by pushing rather than indexing by `i` into duelField.extraDeck
    // so this array never ends up with holes for the skipped non-Pendulum
    // slots. A hole (sparse-array `undefined`) crashes ExtraDeck.
    // updateExtraDeck()'s plain `for` loop over faceUpCards as soon as any
    // extra deck mixes Pendulum and non-Pendulum monsters.
    // Only a Pendulum that went there face-up (from the field: ygo-core's MoveCardCommand sets it
    // "faceup"): the Deck's own Pendulum Extra Deck monsters start face-down, like the rest.
    const pendulumCards = duelField.extraDeck.filter(card => YGOGameUtils.isPendulumCard(card) && card.position === "faceup");
    const extraDeckCards: Array<GameCard | null> = pendulumCards.map(
      card => extraDeck.faceUpCards.find(c => c.cardReference === card) ?? null,
    );

    // delete unused cards
    extraDeck.faceUpCards.forEach((card) => {
      if (card && !extraDeckCards.includes(card)) {
        card.destroy();
      }
    });

    // create cards missing
    for (let i = 0; i < pendulumCards.length; ++i) {
      if (!extraDeckCards[i]) {
        extraDeckCards[i] = new GameCard({ card: pendulumCards[i], duel: this, stats: false });
      }
    }

    extraDeck.faceUpCards = extraDeckCards.reverse() as GameCard[]; // every slot was filled above
    extraDeck.updateExtraDeck();
  }

  public renderHand(playerIndex: number) {
    const gameField = this.fields[playerIndex];
    gameField.hand.render();
  }

  public renderField() {
    // only renders and updates cards
    for (let playerIndex = 0; playerIndex < this.fields.length; ++playerIndex) {
      const gameField = this.fields[playerIndex];

      for (let i = 0; i < gameField.monsterZone.length; ++i) {
        gameField.monsterZone[i].updateCard();
      }

      for (let i = 0; i < gameField.spellTrapZone.length; ++i) {
        gameField.spellTrapZone[i].updateCard();
      }

      gameField.fieldZone.updateCard();
      gameField.hand.render();
      gameField.mainDeck.updateDeck();
      gameField.extraDeck.updateExtraDeck();
    }

    if (this.fields[0]) {
      for (let i = 0; i < 2; ++i) {
        this.fields[0].extraMonsterZone[i].updateCard();
      }
    }

    this.events.dispatch("render-ui");
  }

  /** Slim mode (core/slim-mode.ts) from the settings: the renderer's shadow pass and post-fx, the light's shadows. */
  private applySlimMode() {
    const slim = isSlimMode(this.settings);
    this.slim = slim;
    if (!this.core?.setSlim || this.core.isSlim() === slim) return;
    this.core.setSlim(slim);
    const light = this.duelScene?.mainLight;
    if (light) light.castShadow = !slim;
  }

  /** Slim mode is on (fewer frames drawn). */
  private slim = false;
  private lastFrameAt = 0;

  /** Render on demand (core/render-on-demand.ts): which ticks draw a frame. */
  public readonly renderScheduler = new RenderScheduler(globalUniforms.time);
  /** "always" = the safe mode (a frame every tick), from renderMode(). */
  private renderModeValue: RenderMode = "auto";

  /** Asks for the next frames to be drawn (render on demand). */
  public requestRender(reason = "other") {
    this.renderScheduler.requestRender(reason);
  }

  /** How many frames were drawn and skipped, and why frames were requested. */
  public get renderStats() {
    return this.renderScheduler.stats;
  }

  /** Frame times and long tasks (core/perf-monitor.ts): the perf HUD and the slow-duel suggestion. */
  public readonly frameSampler = new FrameSampler();

  public update() {
    const now = performance.now();
    this.frameSampler.add(now);
    if (!shouldDrawFrame(this.slim, now, this.lastFrameAt)) return;
    this.lastFrameAt = now;
    this.core.tick();
    this.deltaTime = this.core.deltaTime;

    for (const entity of this.entities) {
      if (entity.enabled) {
        entity.update(this.deltaTime);
      }
    }

    const canvas = this.core.renderer.domElement;
    const draw = this.renderScheduler.shouldDraw(now, {
      always: this.renderModeValue === "always",
      // Only a running animation forces frames: a queue waiting on a timer, or a controller left
      // in "playing" (a failed rewind), is covered by the scene check like any still board.
      busy: !!this.commands?.isAnimating?.(),
      scenes: [this.core.scene, this.core.sceneOverlay],
      camera: this.core.camera,
      extra: [canvas.width, canvas.height, this.core.renderFlags()],
    });
    if (draw) this.core.draw();
  }

  public add(entity: YGOEntity) {
    if (entity.gameObject) {
      this.core.scene.add(entity.gameObject);
    }

    this.entities.push(entity);
  }

  public destroy(entity: YGOEntity) {
    const uiElement: YGOUiElement = entity;

    if (uiElement.isUiElement) {
      this.gameController
        .getComponent<YGOMouseEvents>("mouse_events")
        ?.unregisterElement(uiElement);
    }

    if (entity.gameObject) {
      this.core.scene.remove(entity.gameObject);
    }

    const index = this.entities.findIndex((e) => e === entity);
    if (index >= 0) {
      this.entities.splice(index, 1);
    }
  }

  public getActivePlayer() {
    return this.ygo.state.turnPriority;
  }

  public passPriority() {
    if (this.ygo?.state.turnPriority === this.perspective.playerIndex) {
      this.serverActions.ygo.exec({
        command: new YGOCommands.PlayerPriorityCommand({ player: 1 - this.perspective.playerIndex }),
      });
    }
    this.serverActions.ygo.sendPlayerAction({ action: YGOPlayerRemoteActions.OK });
  }

  public setActivePlayer(player: number) {
    if (this.ygo.options.controlOpponentCards) {
      this.serverActions.ygo.setPlayerPriority(player);
    } else {
      this.serverActions.ygo.setPlayerPriority(this.perspective.playerIndex);
    }
  }

  private createShortcuts() {
    this.globalHotKeysManager = new HotKeyManager([{
      keys: "c",
      action: "toggleControls"
    }, {
      keys: "d",
      action: "toggleDuelLogs"
    }, {
      keys: "ArrowLeft",
      action: "previousCommand"
    }, {
      keys: "ArrowRight",
      action: "nextCommand"
    }, {
      keys: "Space",
      action: "space"
    }, {
      keys: "Escape",
      action: "escPressed"
    }, {
      keys: "Shift+P",
      action: "shortcuts"
    }, {
      keys: "k",
      action: "passPriority"
    }, {
      keys: "n",
      action: "nextPhase"
    }, {
      keys: "e",
      action: "endTurn",
      once: true
    }]);

    this.globalHotKeysManager.on("nextPhase", () => {
      if (!canDriveTurn(this)) return;
      this.clearActions();
      goToNextPhase(this);
    });

    this.globalHotKeysManager.on("endTurn", () => {
      if (!canDriveTurn(this)) return;
      this.clearActions();
      void endTurn(this);
    });

    this.globalHotKeysManager.on("passPriority", () => {
      this.passPriority();
    });

    this.globalHotKeysManager.on("toggleControls", () => {
      this.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "controls-menu" });
    });

    this.globalHotKeysManager.on("toggleDuelLogs", () => {
      this.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "duel-log" });
    });

    this.globalHotKeysManager.on("previousCommand", () => {
      this.serverActions.controls.previousCommand();
    });

    this.globalHotKeysManager.on("nextCommand", () => {
      this.serverActions.controls.nextCommand();
    });

    this.globalHotKeysManager.on("space", () => {
      // Undo, reached with Tab: Space presses it, and must not play everything back as well.
      if (focusAnswersSpace()) return;
      if (this.assistController.spaceAction?.()) return;
      if (this.commands.isPlaying()) {
        this.serverActions.controls.pause();
      } else {
        this.serverActions.controls.play();
      }
    });

    this.globalHotKeysManager.on("escPressed", () => {
      // Esc first backs out of what you're doing (a card menu, picking a zone); with nothing open
      // it brings up Settings.
      const action = this.actionManager.action;
      if (action && action.name !== IDLE_ACTION_NAME && !action.uncancellable) {
        this.clearActions();
        return;
      }
      this.events.dispatch("toggle-ui-menu", { group: "game-overlay", type: "settings-menu", data: { currentMenu: SETTINGS_MODAL_TYPE.SETTINGS } });
    }, { background: true });

    this.globalHotKeysManager.on("shortcuts", () => {
      this.events.dispatch("set-ui-menu", { group: "game-overlay", type: "settings-menu", data: { currentMenu: SETTINGS_MODAL_TYPE.CONTROLS } });
    })

    return this.globalHotKeysManager;
  }

  getGameState() {
    return this.ygo.getCurrentStateProps();
  }

  /**
   * The duel's replay. With server-side hidden information this client only
   * holds its own view (the opponent's cards are placeholders), so the full
   * replay comes from the server — which hands it out once the match is over.
   */
  async getReplayData(): Promise<YGOReplayData> {
    if (this.ygo.options.hiddenInfoClient) {
      return this.serverActions.server.requestReplay();
    }
    // Server rooms (rules.roomId) that don't hide information — solo, bot
    // and puzzle rooms, combo recording — hold the whole duel here, so it can
    // be saved mid-duel.
    if ((this.ygo.options as { roomId?: unknown }).roomId) return this.liveReplayData();
    return this.ygo.getReplayData();
  }

  /**
   * A server room's replay as the duel stands. ygo-core's getReplayData redoes
   * the timeline to its end first, which after an undo would replay the undone
   * plays on this client (out of step with the server) and save them too, so
   * those are left out: the replay ends at the current board.
   */
  private liveReplayData(): YGOReplayData {
    const ygo = this.ygo;
    const index = ygo.commands.index;
    const all = ygo.commands.toArray();
    const undone = all.some((cmd, i) => i > index && cmd.scope === YGOCommandScope.GAME);
    if (!undone) return ygo.getReplayData();

    const core: { hasNextCommand: () => boolean } = ygo;
    core.hasNextCommand = () => false;
    let replay: YGOReplayData;
    try {
      replay = ygo.getReplayData();
    } finally {
      delete (core as Partial<typeof core>).hasNextCommand;
    }
    replay.commands = all
      .filter((cmd, i) => i <= index || cmd.scope !== YGOCommandScope.GAME)
      .map((cmd) => cmd.toJSON());
    return replay;
  }

  execCommand(command: Command | string) {
    if (this.ygo.options.controlTogglePriority === false) {
      if (typeof command === "object"
        && command.scope === YGOCommandScope.GAME
        && command.type !== "Duel Turn"
        && command.type !== "Duel Phase"
      ) {
        this.serverActions.ygo.exec({ command: new YGOCommands.PlayerPriorityCommand({ player: this.perspective.playerIndex }) });
      }
    }
    this.serverActions.ygo.exec({ command })
  }

  /** Switches Manual attacks (Assisted Mode) and tells the server, which refuses free-form attacks while it's off. */
  setManualAttacks(on: boolean) {
    this.manualAttacks = on;
    this.serverActions?.room?.send("duel:preferences:set", { manualAttacks: on });
    this.events.dispatch("render-ui");
  }

  clearActions() {
    // clear any action open
    this.actionManager.clearAction();
    this.events.dispatch("clear-ui-action");
  }

  private setupVars() {
    // card_icons.png is also a canvas source (field stats), loaded with CORS by loadAssets. A CSS
    // url() fetched in parallel is a second, non-CORS download of the same 314 KB, so the
    // stylesheet only gets it once that load is done and the file is in the browser's cache.
    const setCardIcons = () => document.documentElement.style.setProperty('--ygo-player-asset-ui-card-icons', `url('${this.cardIconsUrl()}')`);
    this.uiImagesReady.then(() => this.assets.loadImage(this.cardIconsUrl())).then(setCardIcons, setCardIcons);
    document.documentElement.style.setProperty('--ygo-player-asset-ui-game-zones', `url('${this.config.cdnUrl}/images/ui/ic_game_zones.png')`);
    document.documentElement.style.setProperty('--ygo-player-asset-ui-logo', `url('${this.config.cdnUrl}/images/logo_dark.png')`);
    document.documentElement.style.setProperty('--ygo-player-asset-ui-logo-white', `url('${this.config.cdnUrl}/images/logo_white.png')`);
  }

  public createCdnUrl(path: string) {
    return `${this.config.cdnUrl}${path}`;
  }

  /** `releaseGpu`: the canvas is gone for good (see YGOPlayerCore.destroy), not reused by the next duel. */
  public destroyDuelInstance(releaseGpu = false) {
    this.frameSampler.stop();
    try {
      this.gameController.destroyEntity();
    } catch (error) {
      this.logger.swallowed("YGODuel.destroyDuelInstance:gameController", error);
    }

    // Its middle-mouse listeners live on window, not the torn-down canvas.
    this.fieldStats?.destroy();
    this.coachController.dispose();

    this.entities.forEach(entity => {
      try {
        entity.destroyEntity();
      } catch (error) {
        this.logger.swallowed("YGODuel.destroyDuelInstance:entity", error, entity);
      }
    });

    try {
      this.core.destroy(releaseGpu);
    } catch (error) {
      this.logger.swallowed("YGODuel.destroyDuelInstance:core", error);
    }

    this.globalHotKeysManager?.clear();

    if (window.YGODuel === this) window.YGODuel = undefined;

    // Do NOT call this.client.disconnect() here. For connectToServer() sessions,
    // `client` is the app's long-lived socket wrapper, reused across multiple
    // duels in the same tab (rematch / start-another-AI-duel without a reload).
    // YGOSocketClient/YGONativeWSClient's disconnect() permanently unregisters
    // their onAny/frame forwarding listener from the underlying socket/comm —
    // nothing ever re-registers it, so every subsequent duel on that same
    // client would silently stop receiving any server message, hanging forever
    // with no error. The client's real lifecycle (actually leaving the duel
    // page) is owned by the caller (e.g. DuelFeature's own cleanup), not by a
    // single duel instance being torn down.
  }

  public endDuel() {
    this.isGameActive = false;
    this.actionManager.actionsEnabled = false;
  }
}
