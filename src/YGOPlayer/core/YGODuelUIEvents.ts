import type { Card, YGODuelEvents, YGOReplayData } from "ygo-core";
import type { CardActivatedEvent } from "../domain/card-activated";
import type { AssistQueryResult } from "../domain/assist-query";
import type { DropIntent } from "../domain/hand-drag";
import type { YGOEndGameAction } from "../domain/end-game";
import type { PuzzleNextRequest, PuzzleRetryRequest } from "../domain/puzzle-retry";
import type { GameCard } from "../game/GameCard";

/** The game-level flags the UI controller hands every menu/action as `config`. */
export interface UiGameConfig {
    actions: boolean
    startReplay: boolean
}

/** A floating action (card menu, attack selection, ...) the UI controller renders. */
export interface YGOUiActionEvent {
    type: string;
    /** Spread into the action component as props. */
    data?: object;
}

/** A menu in one of the UI controller's groups ("game-overlay", "game-popup", ...). */
export interface YGOUiMenuEvent {
    group: string;
    type: string;
    /** Spread into the menu component as props. */
    data?: object;
}

/** Closes every menu in `group`, or else the menu of that `type`. */
export interface YGOUiCloseMenuEvent {
    group?: string;
    type?: string;
}

export interface YGOUiMenuVisibilityEvent {
    group?: string;
    type?: string;
    visibility: boolean;
}

/** A card was pressed in the 3D field or a card list. (Card lists also send
 * React touch events here; listeners read it as a mouse event.) */
export interface YGOCardPointerEvent {
    card: Card | null;
    event: MouseEvent;
}

/** A card was released. A field zone sends its GameCard rather than the Card. */
export interface YGOCardPointerUpEvent {
    card: Card | GameCard | null;
    event: MouseEvent;
}

/** The target an attack is aimed at while picking it (ActionAttackSelection). */
export interface YGOAttackAimEvent {
    player: number;
    attackerZone: string;
    targetZone: string | null;
    direct: boolean;
    /** Board point the arrow snapped to. */
    position: { x: number; y: number; z: number };
}

/**
 * The duel's UI event bus (YGODuel.events): every event the player emits
 * between core/, game/, actions/ and the React UI, with its payload. Built
 * from the existing dispatch / on call sites; compile-time only.
 */
export interface YGODuelUIEvents {
    "render-ui": () => void;

    "set-ui-action": (args: YGOUiActionEvent) => void;
    "clear-ui-action": () => void;
    "set-ui-menu": (args: YGOUiMenuEvent) => void;
    "toggle-ui-menu": (args: YGOUiMenuEvent) => void;
    "close-ui-menu": (args: YGOUiCloseMenuEvent) => void;
    "set-ui-menu-visibility": (args: YGOUiMenuVisibilityEvent) => void;
    "update-game-ui-config": (config: Partial<UiGameConfig>) => void;

    "enable-game-actions": () => void;
    "disable-game-actions": () => void;
    "commands-process-completed": () => void;

    "on-card-mouse-down": (args: YGOCardPointerEvent) => void;
    "on-card-mouse-up": (args: YGOCardPointerUpEvent) => void;
    "set-selected-card": (args: { card: Card | null | undefined; player?: number }) => void;

    "logs-updated": (logs: YGODuelEvents.DuelLog[]) => void;
    "duel-update-player-life-points": (args: YGODuelEvents.LifePoints) => void;
    /** An attack struck: the board point it hit (a damage number shows there) and the defending player. */
    "battle-impact": (args: { position: { x: number; y: number; z: number }; player: number }) => void;
    /** The attack aiming arrow snapped onto a target (`direct` for the opponent's side), or null when it left it / aiming ended. */
    /** A card's effect was activated (the Activate handler): the opponent's get a banner (ActivationBanner). */
    "card-activated": (args: CardActivatedEvent) => void;
    "attack-aim": (args: YGOAttackAimEvent | null) => void;
    "system-chat-message": (args: { message: string }) => void;

    "game-defeat": (args: { player: number }) => void;
    "end-game-action": (args: { action: YGOEndGameAction; loser: number; replay: YGOReplayData | null }) => void;
    "puzzle-retry": (args: PuzzleRetryRequest) => void;
    "puzzle-next": (args: PuzzleNextRequest) => void;

    // Room events from the server (room-events.ts); payloads are read defensively.
    "puzzle-state": (data: unknown) => void;
    "duel-preferences": (data: unknown) => void;
    "deck-search-contents": (data: unknown) => void;
    "deck-search-taken": (data: unknown) => void;
    "opponent-zone-viewing": (data: unknown) => void;
    "opponent-deciding": (data: unknown) => void;
    "activation-option": (data: unknown) => void;
    /** An activation's effect text / highlight changed after it was shown (its option arrived, item 66). */
    "card-activation-updated": (args: { commandId: number; desc?: string; highlight: import("../domain/activated-effect").TextRange[] }) => void;

    // Assisted Mode
    "assist-options": (options: AssistQueryResult | null) => void;
    "assist-refresh": (payload?: object) => void;
    /** The server took Assisted Mode off for the rest of this game (its rules engine broke down): AssistOffNotice tells the player. */
    "assist-off": () => void;
    "assist-notice": (payload?: { message?: string }) => void;
    /** The board lost track of the server's duel (domain/board-desync.ts): BoardDesyncBanner shows it. */
    "board-desync": (payload: { notice: import("../domain/board-desync").BoardDesyncNotice | null }) => void;
    /** The "Your turn" hint banner showed or went away (the first-duel tips wait for it). */
    "turn-hint": (payload: { showing: boolean }) => void;
    /** The options panel: an engine question waits on the local player, shown to them (ui/local-deciding.ts), or no longer. */
    "local-decision": (payload: { open: boolean }) => void;
    /** The card detail opened from the activation banner / a duel log row is up, or closed (ui/detail-thinking.ts). */
    "card-detail-thinking": (payload: { open: boolean }) => void;
    /** The options panel: a prompt or any chain window reached the local player (ui/local-deciding.ts relayDecisionOpen), or no longer. Relayed as duel:deciding. */
    "relay-decision": (payload: { open: boolean; cardName?: boolean }) => void;
    "assist-choice-start": (payload?: { code?: number }) => void;
    "assist-choice-done": (payload?: { error?: unknown; notices?: string[] }) => void;
    /** A card menu picked one of the engine's moves (Master Duel style): the options panel sends it. */
    "assist-choose-row": (row: AssistChooseRowEvent) => void;

    /** Dragging a card from the hand (core/components/YGOHandDrag): what the overlay shows; null when it ends. */
    "hand-drag-state": (state: HandDragUiState | null) => void;
}

/** A move picked from a card menu, or made by dropping a hand card (`drop`: where it went). */
export interface AssistChooseRowEvent {
    key: string;
    commandType: string;
    data: unknown;
    /** Where a hand card goes; a double-click's summon has one too, with no zone. */
    drop?: Omit<DropIntent, "at">;
    /** The card was dragged there. */
    dragged?: boolean;
}

export interface HandDragUiState {
    /** The Set chip is a target (the card can be Set). */
    set: boolean;
    /** The pointer is over the Set chip. */
    overSet: boolean;
    /** Shift is held (a monster dropped on a zone is Set). */
    shift: boolean;
    /** The zone under the pointer is a target. */
    overZone: boolean;
}
