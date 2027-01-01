import type { CardData } from "ygo-core";
import type { AssistQueryResult } from "../domain/assist-query";
import { SHOWS_CARD_NAMES } from "../domain/card-names";
import { keepsDropIntent, type DropIntent } from "../domain/hand-drag";
import { cardToPlaceAfter } from "../domain/assist-place-card";

/** A board card double-clicked during an effect's card choice: a hand card, or the card in a field zone. */
export type PromptDoublePickTarget = { kind: "hand"; player: number; code: number } | { kind: "zone"; zone: string; code: number };

/** `turn`: the turn the choice is for, where a late one must not be played in the next (an End Turn's steps). */
export type AssistAction = { commandType: string; data: Record<string, unknown>; turn?: number };

/** What the engine answers a choice with: notices to show, e.g. the bot's response. */
export type AssistChoiceResult = { notices?: string[] };

/** The notices in a choice's answer (the judge sends them as is, see YGOAssistActions). */
function choiceResult(res: unknown): AssistChoiceResult {
  const notices = (res as { notices?: unknown } | null | undefined)?.notices;
  return Array.isArray(notices) ? { notices: notices.filter((n): n is string => typeof n === "string") } : {};
}

/**
 * How long an assisted query / choice waits for the server. The server answers once it holds the
 * engine's lock, which a bot's turn search keeps for up to its budget (BOT_SEARCH_BUDGET_MS, 60 s on
 * prod): a long wait is normal then and is never an error. A choice still unanswered after
 * ASSIST_SLOW_MS says so calmly (onSlowChoice); only an ack missing for ASSIST_LOST_MS (a lost ack,
 * a reconnect) is given up on, so the panel can never stay busy for good.
 */
export const ASSIST_SLOW_MS = 15_000;
export const ASSIST_LOST_MS = 90_000;
/** The error a query / choice given up on rejects with (duel-status.ts words it). */
export const ASSIST_NO_ANSWER = "no answer";

/** Whether `err` is a query / choice given up on for want of an answer (not a refusal). */
export function isNoAnswer(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { error?: unknown }).error === ASSIST_NO_ANSWER;
}

export type AssistOptionsListener = (options: AssistQueryResult | null) => void;

/** What the controller needs from the duel (YGODuel satisfies it). */
export interface AssistControllerHost {
  assist?: { query(says?: { shows?: string[] }): Promise<unknown>; names?: unknown; choose(action: AssistAction): Promise<unknown> };
  events: {
    dispatch(event: "assist-options", options: AssistQueryResult | null): void;
    dispatch(event: "render-ui"): void;
    dispatch(event: "assist-off"): void;
    on(event: "assist-options", cb: AssistOptionsListener): void;
    off(event: "assist-options", cb: AssistOptionsListener): void;
  };
  ygo?: { options?: { assistedMode?: boolean }; state?: { registerCardData?(cards: CardData[]): void; getCardData?(code: number): { type?: string } | null | undefined } };
}

/**
 * Assisted Mode: the one owner of the engine's current options for this
 * player. Every query goes through here (the panel's refreshes and the card
 * menus' / phase menu's own queries alike), so the newest answer always wins:
 * a response that arrives after a newer query was sent is dropped. Every
 * change is published once as the "assist-options" duel event — the panel
 * draws it (behind its animation gate), pile viewers frame what it offers,
 * and card menus route matching moves through the engine with `options`.
 */
export class YGOAssistController {
  /** The newest options the engine answered (null: none / unavailable). */
  public options: AssistQueryResult | null = null;
  /** Space passes the panel's Continue / Don't respond row — returns true when it did. */
  public spaceAction: (() => boolean) | null = null;
  /** A click on a hand card picks it for an effect's choice — returns true when it did. */
  public handPick: ((player: number, code: number) => boolean) | null = null;
  /** A double-click on a board card while an effect asks for a card: picks it (and confirms when
   * that completes the choice) — returns true when the card is a candidate (ui/quick-action.ts). */
  public promptDoublePick: ((target: PromptDoublePickTarget) => boolean) | null = null;

  /** A card just dragged from the hand: its zone and position answer the engine's questions about that move. */
  public dropIntent: DropIntent | null = null;

  /** The card the engine's zone question is for ("Choose a zone for …"), when that is certain. */
  public cardToPlace: number | null = null;

  private requestId = 0;
  private pending = 0;
  private choosing = 0;
  /** The query `options` came from, and the newest query sent before the last choice. */
  private optionsRequest = 0;
  private answeredRequest = -1;

  constructor(private host: AssistControllerHost) {}

  /** Queries still on their way. */
  get inFlight(): number {
    return this.pending;
  }

  /**
   * The human already answered the question `options` shows (a choice was sent after it was
   * asked), and no newer answer has come in yet. On the bot's turn the next query waits for the
   * engine's lock, which the bot's search holds for up to a minute: the old window stays in
   * `options` all that time though nothing waits on the human any more (item 65).
   */
  get answered(): boolean {
    return this.options !== null && this.answeredRequest >= this.optionsRequest;
  }

  /**
   * Asks the engine for the current options. The newest query's answer
   * becomes `options` and is published; a superseded one is dropped (but
   * still returned to its caller). Rejects when the query fails.
   */
  async query(): Promise<AssistQueryResult | null> {
    const assist = this.host.assist;
    if (!assist) return null;
    const requestId = ++this.requestId;
    this.pending++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.pending--;
    };
    // The real answer is applied whenever it comes, as long as no newer query was sent since: a
    // read only, so a late one is as good as an early one (and never applied twice).
    // A page that can't ask for the names doesn't say it has their window: the server then picks the name.
    const answer = assist.query(assist.names ? { shows: SHOWS_CARD_NAMES } : undefined).then((raw) => {
      const res = raw as AssistQueryResult;
      // Card data the server sent for the cards these options name (a Deck
      // card this client never saw), so names and art show.
      const cards = (res as { cards?: CardData[] } | null)?.cards;
      if (Array.isArray(cards) && cards.length) this.host.ygo?.state?.registerCardData?.(cards);
      if (this.requestId === requestId) this.publish(res, requestId);
      if (res && !res.available && res.off) this.leaveAssistedMode();
      return res;
    }, (error: unknown) => {
      if (this.requestId === requestId && !released) this.publish(null, requestId);
      throw error;
    }).finally(release);
    // A lost ack: give up (the options on screen stay; the next refresh asks again).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lost = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        release();
        this.answeredRequest = -1;
        reject({ error: ASSIST_NO_ANSWER });
      }, ASSIST_LOST_MS);
    });
    return Promise.race([answer, lost]).finally(() => clearTimeout(timer));
  }

  /** From here on every move is made by hand, attacks included, as in a duel that never had the mode. */
  private leaveAssistedMode(): void {
    const options = this.host.ygo?.options;
    if (!options?.assistedMode) return;
    options.assistedMode = false;
    this.host.events.dispatch("render-ui");
    this.host.events.dispatch("assist-off");
  }

  /** query() for callers that only want `options` brought up to date (errors become null options). */
  refresh(): Promise<void> {
    return this.query().then(() => undefined, () => undefined);
  }

  /** Called once when a choice has waited ASSIST_SLOW_MS (the panel says it's still waiting). */
  public onSlowChoice: (() => void) | null = null;

  /**
   * Sends a choice once (never again: the server may have applied it). Resolves with its answer;
   * an answer missing for ASSIST_LOST_MS rejects with ASSIST_NO_ANSWER, and if it does arrive after
   * all, the options are asked for again so the board's state shows.
   */
  choose(action: AssistAction): Promise<AssistChoiceResult> {
    if (!this.host.assist) return Promise.reject(new Error("Assisted Mode is not available"));
    this.cardToPlace = cardToPlaceAfter(
      this.cardToPlace,
      action,
      (this.options as { prompt?: { kind?: string } } | null)?.prompt?.kind,
      (code) => /Spell|Trap/.test(this.host.ygo?.state?.getCardData?.(code)?.type ?? ""),
    );
    this.answeredRequest = this.requestId;
    this.choosing++;
    let gaveUp = false;
    const answer = this.host.assist.choose(action).then(choiceResult, (error: unknown) => {
      // The move was refused: nothing of it follows for the drop to answer.
      this.dropIntent = null;
      throw error;
    });
    answer.then(() => { if (gaveUp) void this.refresh(); }, () => { if (gaveUp) void this.refresh(); });
    const slow = setTimeout(() => this.onSlowChoice?.(), ASSIST_SLOW_MS);
    let lostTimer: ReturnType<typeof setTimeout> | undefined;
    const lost = new Promise<never>((_, reject) => {
      lostTimer = setTimeout(() => { gaveUp = true; reject({ error: ASSIST_NO_ANSWER }); }, ASSIST_LOST_MS);
    });
    return Promise.race([answer, lost]).finally(() => {
      clearTimeout(slow);
      clearTimeout(lostTimer);
      this.choosing--;
    });
  }

  /**
   * A drop from the hand is about to send its move: remember where it went. Answers to queries
   * sent before it are dropped (they'd show the board from before the move, and end the intent).
   */
  setDropIntent(intent: DropIntent): void {
    this.requestId++;
    this.dropIntent = intent;
  }

  /** The drop's zone answered the engine's zone question (it answers no second one). */
  markDropPlaced(): void {
    if (this.dropIntent) this.dropIntent = { ...this.dropIntent, placed: true };
  }

  clearDropIntent(): void {
    this.dropIntent = null;
  }

  /** Drops the current options (and any answer still on its way). */
  clear(): void {
    this.requestId++;
    if (this.options !== null) this.publish(null, this.requestId);
  }

  subscribe(listener: AssistOptionsListener): () => void {
    const cb = (options: AssistQueryResult | null) => listener(options);
    this.host.events.on("assist-options", cb);
    return () => this.host.events.off("assist-options", cb);
  }

  /** Installs the Space handler; the returned function removes it (if still the current one). */
  setSpaceAction(action: () => boolean): () => void {
    this.spaceAction = action;
    return () => {
      if (this.spaceAction === action) this.spaceAction = null;
    };
  }

  /** Installs the hand-card pick handler; the returned function removes it (if still the current one). */
  setHandPick(pick: (player: number, code: number) => boolean): () => void {
    this.handPick = pick;
    return () => {
      if (this.handPick === pick) this.handPick = null;
    };
  }

  /** Installs the double-click pick handler; the returned function removes it (if still the current one). */
  setPromptDoublePick(pick: (target: PromptDoublePickTarget) => boolean): () => void {
    this.promptDoublePick = pick;
    return () => {
      if (this.promptDoublePick === pick) this.promptDoublePick = null;
    };
  }

  private publish(options: AssistQueryResult | null, requestId: number) {
    this.optionsRequest = requestId;
    // The drop's move is over once the engine stops asking about it (and no answer is on its way).
    if (this.dropIntent && this.choosing === 0 && !keepsDropIntent(options)) this.dropIntent = null;
    this.options = options;
    this.host.events.dispatch("assist-options", options);
  }
}
