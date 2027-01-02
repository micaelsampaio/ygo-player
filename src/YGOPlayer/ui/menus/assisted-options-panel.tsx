import { hiddenPromptCard } from "../../domain/readable-card";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASSIST_SLOW_TEXT, assistFeedback } from "./assist-feedback";
import { isNoAnswer } from "../../core/YGOAssistController";
import { hasUndoneMoves } from "../../core/undone-moves";
import type { YGODuel } from "../../core/YGODuel";
import type { AssistChooseRowEvent } from "../../core/YGODuelUIEvents";
import { YGOClientType, YGODuelPhase } from "ygo-core";
import { HIGHLIGHT_CSS } from "../../game/meshes/highlight-frame";
import { promptKey } from "../assist-zones";
import { assistErrorMessage, assistUnavailableReason, phaseLabel } from "../duel-status";
import { useDuelTurnState } from "../use-duel-turn-state";
import { assistPanelTitle, mustStayOpen, opponentWaitingText, yourChainLinkText } from "../assist-respond";
import { AnimationGate, createAnimationGate } from "./animation-gate";
import { endsSettle } from "./choice-settle";
import { GROUP_COLLAPSE_AT } from "./special-summon-groups";
import { canSummonFromExtraDeck, offeredPileCodes } from "./extra-deck-highlight";
import { useChainStops } from "./duel-preferences";
import { isTouchPrimary } from "../../scripts/touch";
import { promptAsSeen, promptTitle, singlePromptAnswer, LOC_GRAVE, LOC_REMOVED, type PromptResponse } from "../assist-prompt";
import { AssistQueryResult, chainTopName, chainableText, isCommandData, OptionRow, sectionsFor, spaceRow, TONE_TITLE, type Tone } from "../assist-sections";
import { staleOwnTurnOptions } from "./stale-own-turn";
import { chainDialogFor } from "./chain-dialog-rule";
import { HighlightTarget, promptTargets, rowHighlightTargets, TONE_CSS, useCardHighlights, useExtraDeckHighlight, usePileHighlight } from "./assist-highlights";
import { useAskAgain } from "./use-ask-again";
import { useUnread } from "./use-unread";
import { PressAgain } from "./press-again";
import { usePanelPlacement } from "./use-panel-placement";
import { PromptView } from "./assist-prompt-view";
import { isMasterDuelStyle } from "../assist-card-actions";
import { ChainPromptDialog } from "./prompt-dialog/ChainPromptDialog";
import { MdPromptDialog } from "./prompt-dialog/PromptDialog";
import { triggerKeysOf } from "../../domain/assist-query";
import { classifyAnswer } from "./chain-window-hold";
import type { CountdownMemory } from "./prompt-dialog/auto-pass-countdown";
import { canPreview, coachHintsOf, coachPickOf, isShareTag, SHARE_SOURCE, coachResponsesOf, coachTags, decisionKey, responseFor, opponentChainTop, responseTags, type CoachPreview } from "../../domain/coach";
import { useCoach } from "./coach-panel";
import { idleNudgeText, useIdleFor } from "../idle-nudge";
import { failsAtTurnEnd } from "../puzzle/puzzle-state";
import { autoAdvanceRow, CHAIN_HINT, publicChainTopName, turnHintFor } from "../turn-hint";
import { activatedEffectText } from "../../domain/activated-effect";
import { isScaleDesc } from "../../domain/pendulum";
import { readNewToBotDuels, useTurnHint } from "./use-turn-hint";
import { TurnHintBanner } from "./turn-hint-banner";
import { endTurn } from "../../domain/phase-navigation";
import { LOCAL_DECISION_EVENT, RELAY_DECISION_EVENT, localDecisionOpen, relayDecisionOpen } from "../local-deciding";

/** The name the server posts its duel notices under (ygo-socket-server duel/notice.ts DUEL_NOTICE_NAME). */
const DUEL_NOTICE_NAME = "ℹ️ Duel";
/** How often a window shown on the bot's turn is checked again (it can close server-side). */
const OPEN_WINDOW_RECHECK_MS = 3000;
import { keyCardNote, liveHandTraps, type HeldChance } from "../../domain/coach-live";
import { shownByOpp } from "./use-coach-now";

/** The longest a chain question waits for its activation to reach the board. */
const CHAIN_AHEAD_MAX_MS = 3000;

/** How long the panel waits after a choice for the moves it caused to start (unless its answer says there are none: choice-settle.ts). */
const CHOICE_SETTLE_MS = 700;

/** Mouse clicks don't focus the panel's own controls: Space stays the panel's Continue / Next Phase. */
export const keepFocusOff = (e: { preventDefault(): void }) => e.preventDefault();

/** A prompt that finishes the human's own move (where to put the card, in which position). */
export function isOwnMovePrompt(result: AssistQueryResult | null | undefined): boolean {
  const prompt = (result as { pending?: string; prompt?: { kind?: string } } | null | undefined);
  return prompt?.pending === "prompt" && (prompt.prompt?.kind === "place" || prompt.prompt?.kind === "position");
}

const ERROR_VISIBLE_MS = 6000;
/** Said once the hint banner's ✕ is pressed: it is for good, and this is the way back (game-settings.tsx). */
export const HINTS_OFF_TEXT = "Hints are off. Turn them on again in Settings: Your turn hints.";
/** How long the human's Draw / Standby Phase shows before it passes by itself (the board settles). */
export const AUTO_ADVANCE_MS = 600;
/** How long an undo just asked for holds that back: its answer is on its way (or it is refused, and the phase passes after all). */
export const UNDO_ANSWER_MS = 10_000;
/** The bot duel chain window's countdown for players new to bot duels, in seconds. */
export const AUTO_PASS_SECONDS = 10;
const NOTICE_VISIBLE_MS = 6000;

/**
 * Opt-in ("assisted mode") panel showing the human player the REAL legal
 * options ocgcore currently offers — the same data botDecision.ts already
 * drives the bot from — instead of only the free-form honor-system card
 * menus. The human's own chain windows ("Respond") and the effect prompts the
 * engine holds for them ("Your choice": which card, which Tribute, yes/no…)
 * are shown here too. Additive: when there's nothing to offer (not your
 * turn, a query in flight) it stays up with a one-line reason instead of
 * vanishing, and the existing card-hand/card-zone menus stay fully usable
 * as a fallback either way. Renders nothing if the room didn't enable
 * assisted mode.
 */
export function AssistedOptionsPanel({ duel, isMobileLayout = false, boardTaken = false, logOpen = false }: {
  duel: YGODuel;
  isMobileLayout?: boolean;
  /** A card's menu, a selection or a dialog is open (YGOUiController): the hint banner steps aside. */
  boardTaken?: boolean;
  /** The duel log is open: the panel folds, so the log has its column. */
  logOpen?: boolean;
}) {
  const [result, setResult] = useState<AssistQueryResult>({ available: false });
  /** Counts the engine's answers: two windows in a row can look the same (two open ones). */
  const [resultSeq, setResultSeq] = useState(0);
  // True until the first query answers, so the panel says "Checking…" instead of guessing a reason.
  const [loading, setLoading] = useState(true);
  // The row whose choice is in flight (spinner on it, every row disabled).
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  // The prompt just answered: its dialog closes at once instead of staying up, greyed out,
  // while the moves the answer caused play out. Kept by identity, so the server's next prompt
  // (a new object, even one asking the same thing again) shows; cleared if the answer fails.
  const [answeredPrompt, setAnsweredPrompt] = useState<unknown>(null);
  /** Choices the server took: a card name asked for twice in a row is a new question, with an empty search. */
  const [taken, setTaken] = useState(0);
  // Long groups (a full Extra Deck) fold behind their title; the ones opened, by title.
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());
  const toggleGroup = (title: string) => setOpenGroups((prev) => {
    const next = new Set(prev);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });
  const [error, setError] = useState<string | null>(null);
  /** `error` answers a declared card name: only then it belongs in the card name window. */
  const [nameRefused, setNameRefused] = useState(false);
  // Short-lived notice (e.g. a card-menu move the engine doesn't offer right now).
  const [notice, setNotice] = useState<string | null>(null);
  const [pressAgain, setPressAgain] = useState<{ x: number; y: number } | null>(null);
  const closePressAgain = useCallback(() => setPressAgain(null), []);
  const [hover, setHover] = useState<HighlightTarget | null>(null);
  // The last move or answer was made with the keyboard: the question it raises takes the focus.
  // Only that one: a later question (the opponent's doing, say) leaves the focus where it is.
  const byKeyboardRef = useRef(false);
  const turnState = useDuelTurnState(duel);
  const coach = useCoach(duel);

  const enabled = !!duel.assist && duel.client.type === YGOClientType.PLAYER && !!duel.ygo?.options?.assistedMode;
  // Publishes the setting on duel.chainStops (shown and changed on the bottom-right chain button).
  useChainStops(duel, enabled);

  // A new result waits for the running animation (the card being activated,
  // the bot's spotlight, the moves queued after it) to finish before it
  // shows — rows, frames and prompts alike. Until then `held` keeps the old
  // rows disabled and unframed. Released on the next enable-game-actions
  // (the queue drained), with a poll as the backstop.
  const [held, setHeld] = useState(false);
  // The last answer was a chain window ahead of the board (chainAheadOfBoard): keep asking.
  const chainAheadRef = useRef(false);
  const aheadSinceRef = useRef(0);
  const gateRef = useRef<AnimationGate<AssistQueryResult> | null>(null);
  // The decision on screen (decisionKey), null once a choice for it is sent: the same decision asked
  // again is kept as is (chain-window-hold.ts), never hidden and shown again with a fresh countdown.
  const shownKeyRef = useRef<string | null>(null);
  // The chain dialog's countdown, kept across a remount of the same window (auto-pass-countdown.ts).
  const countdownMemoryRef = useRef<CountdownMemory["current"]>(null);
  // Right after a choice the server's answer can arrive before the moves it
  // caused (the bot's response, paced on the server): the board is still
  // for a moment, then animates. Hold the next options through that gap.
  const settleUntilRef = useRef(0);
  /** The answer the gate was offered last: the one it may be holding. */
  const offeredRef = useRef<AssistQueryResult | null>(null);
  const holdAfterChoice = () => { settleUntilRef.current = Date.now() + CHOICE_SETTLE_MS; };
  if (!gateRef.current) {
    // Whose turn it is counts when the answer is let through, not when it came: the choice's own moves
    // may still be playing then, and the turn change behind them.
    const settling = () => Date.now() < settleUntilRef.current
      && !endsSettle(offeredRef.current, duel.ygo?.state?.turnPlayer === duel.perspective.playerIndex);
    gateRef.current = createAnimationGate(() => !!duel.commands?.isBusy?.() || settling(), (next: AssistQueryResult) => {
      shownKeyRef.current = decisionKey(next);
      setResult(next);
      setResultSeq((n) => n + 1);
      setHeld(false);
    });
  }
  const gate = gateRef.current;
  // The server's moves received when the newest answer came: a held answer older than a later move
  // may be about a window that is gone by the time the board is still.
  const answeredAtMoveRef = useRef(0);
  const movesReceived = () => duel.serverActions?.movesReceived ?? 0;
  /** Drops a held answer a later move made outdated (the panel stays held). Returns whether it did: ask again. */
  const dropOutdated = () => {
    if (!gate.holding || answeredAtMoveRef.current === movesReceived()) return false;
    gate.drop();
    setHeld(true);
    return true;
  };

  // The engine's options live in duel.assistController (card menus route
  // through them at once, pile viewers frame what they offer); the panel asks
  // it to re-query and draws each new answer once the animation allows.
  const controller = duel.assistController;
  const refresh = ({ hold = false }: { hold?: boolean } = {}) => {
    if (!enabled || !duel.assist) return;
    // Asked mid-animation right after a choice (or an undo): the rows on screen are about to be
    // replaced. Any other re-ask (a notice, an animation's end) leaves the decision on screen up:
    // the answer replaces it only if it's a different one.
    if (hold && duel.commands?.isBusy?.()) setHeld(true);
    void controller.refresh();
  };
  // A choice is being sent for the decision on screen: whatever the engine answers next is new.
  const answeredRef = useRef<() => void>(() => {});
  const forgetShown = () => { shownKeyRef.current = null; };

  useEffect(() => {
    // Don't ask the server anything in a room that never enabled assisted mode.
    if (!enabled) return;
    const unsubscribe = controller.subscribe((options) => {
      // The zone / position of the move just chosen: the engine asks before anything of it plays
      // and nothing comes in between, so it shows at once instead of after the choice's settle.
      if (isOwnMovePrompt(options)) settleUntilRef.current = 0;
      answeredAtMoveRef.current = movesReceived();
      // A chain question about a link the board hasn't shown yet waits (re-asked on the next
      // enable-game-actions, when that activation has played).
      // Never longer than CHAIN_AHEAD_MAX_MS: a board that doesn't track that chain still gets asked.
      // The decision on screen asked again (the 3 s re-check, a notice): replaced at once, never
      // held, so its dialog stays up and its countdown runs on (item 27).
      const answer = classifyAnswer({
        options,
        shownKey: shownKeyRef.current,
        boardChainLength: duel.ygo?.state?.chain?.length ?? 0,
        aheadSince: aheadSinceRef.current,
        now: Date.now(),
        maxAheadMs: CHAIN_AHEAD_MAX_MS,
      });
      aheadSinceRef.current = answer.aheadSince;
      if (answer.action === "wait-for-board") {
        chainAheadRef.current = true;
        setHeld(true);
        setLoading(false);
        return;
      }
      chainAheadRef.current = false;
      if (answer.action === "keep" && options) {
        gate.drop();
        setResult(options);
        setHeld(false);
      } else {
        offeredRef.current = options;
        if (!gate.offer(options ?? { available: false })) setHeld(true);
      }
      setLoading(false);
    });
    refresh();
    // Every executed command toggles disable→enable around its animation;
    // clearing on "disable" would flicker the panel (and rebuild every
    // frame) on each one. The re-query on "enable" replaces the result
    // anyway, and a click on a now-stale row is safely rejected server-side.
    const onEnable = () => { if (!dropOutdated()) gate.flush(); refresh(); };
    // A card's own menu can make an assisted move too (YGOGameActions.routeAssisted).
    const onMenuStart = () => {
      answeredRef.current();
      forgetShown();
      setPendingKey("menu");
      setError(null);
    };
    const onMenuDone = (payload?: { error?: unknown; notices?: string[] }) => {
      setPendingKey(null);
      holdAfterChoice();
      // No answer (yet) is not a refusal: a calm notice, the panel stays usable.
      setNameRefused(false);
      if (payload?.error) (isNoAnswer(payload.error) ? setNotice : setError)(assistErrorMessage(payload.error));
      if (payload?.notices?.length) setNotice(payload.notices.join(" · "));
      refresh({ hold: true });
    };
    const onNotice = (payload?: { message?: string }) => { if (payload?.message) setNotice(payload.message); };
    // An undo / redo moved the duel (in a bot duel the server rebuilt its
    // engine there): the options on screen belong to the old position.
    const onTimelineMoved = () => { autoDoneRef.current = null; forgetShown(); setError(null); refresh({ hold: true }); };
    // The server's own notices ("Duel": the bot is planning its turn, paused for you…) mean the duel
    // moved on the engine's side: a window shown on screen may be gone (room d59763ed, 2026-11-10:
    // "the bot's turn is paused" stayed up while the bot was thinking). Ask again.
    const onDuelNotice = (data?: { username?: string }) => { if (data?.username === DUEL_NOTICE_NAME) refresh(); };
    duel.ygo.events.on("chat-message", onDuelNotice);
    duel.events.on("assist-refresh", onTimelineMoved);
    duel.events.on("enable-game-actions", onEnable);
    duel.events.on("assist-choice-start", onMenuStart);
    duel.events.on("assist-choice-done", onMenuDone);
    duel.events.on("assist-notice", onNotice);
    // A choice waiting on the engine (the bot's turn search holds it for up to a minute): say so.
    controller.onSlowChoice = () => setNotice(ASSIST_SLOW_TEXT);
    return () => {
      controller.onSlowChoice = null;
      duel.ygo.events.off("chat-message", onDuelNotice);
      duel.events.off("enable-game-actions", onEnable);
      duel.events.off("assist-choice-start", onMenuStart);
      duel.events.off("assist-choice-done", onMenuDone);
      duel.events.off("assist-notice", onNotice);
      duel.events.off("assist-refresh", onTimelineMoved);
      unsubscribe();
      controller.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, enabled]);

  // Master Duel style card menus hand their engine move to the panel, which sends it like its own rows.
  // A drop from the hand does too, with where it went (its zone / position answer what the engine asks next).
  const chooseRowRef = useRef<(row: { key: string; commandType: string; data: Record<string, unknown>; drop?: AssistChooseRowEvent["drop"]; dragged?: boolean }) => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    const onChooseRow = ({ data, ...row }: AssistChooseRowEvent) => { if (isCommandData(data)) chooseRowRef.current({ ...row, data }); };
    duel.events.on("assist-choose-row", onChooseRow);
    return () => duel.events.off("assist-choose-row", onChooseRow);
  }, [duel, enabled]);

  // Space = the panel's Continue / Don't respond row (see YGOAssistController.spaceAction).
  const spaceActionRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    if (!enabled) return;
    return duel.assistController.setSpaceAction(() => spaceActionRef.current());
  }, [duel, enabled]);

  // Backstop for a held result: an animation that ends without an
  // enable-game-actions (an undo, a replay jump) still releases it.
  useEffect(() => {
    if (!held) return;
    const timer = setInterval(() => {
      if (chainAheadRef.current) {
        // Still waiting for the chain's activation to reach the board: ask again once it's idle.
        if (!duel.commands?.isBusy?.() && duel.assistController.inFlight === 0) void controller.refresh();
        return;
      }
      if (!duel.commands?.isBusy?.() && dropOutdated()) { void controller.refresh(); return; }
      if (!gate.flush() && !gate.holding && !duel.commands?.isBusy?.() && duel.assistController.inFlight === 0) setHeld(false);
    }, 250);
    return () => clearInterval(timer);
  }, [held, gate, duel]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // A bot duel's own-turn options left over in its turn: no rows, no glow (stale-own-turn.ts).
  const botDuelRoom = !!(result as { botDuel?: boolean }).botDuel || !!(duel.ygo?.options as { botDuel?: unknown } | undefined)?.botDuel;
  const staleOwnTurn = staleOwnTurnOptions(result as { available?: boolean; pending?: string }, { botDuel: botDuelRoom, isLocalTurn: turnState.isLocalTurn });
  const isActive = enabled && result.available && !staleOwnTurn;

  // A window on the bot's turn may close on the engine's side without the board moving (the bot
  // passes on for you, then thinks for a minute): while one is on screen, ask again every few
  // seconds so "the bot's turn is paused" never outlives it (room 4f758c59, 2026-11-10).
  const showingBotTurnWindow = isActive && result.available && result.pending === "chain" && !turnState.isLocalTurn;
  useEffect(() => {
    if (!showingBotTurnWindow) return;
    const timer = setInterval(() => {
      if (!duel.commands?.isBusy?.() && duel.assistController.inFlight === 0) void duel.assistController.refresh();
    }, OPEN_WINDOW_RECHECK_MS);
    return () => clearInterval(timer);
  }, [showingBotTurnWindow, duel]);
  // Two people: what the server holds for this player may come with nothing on the board to say so.
  const opponentResponding = useAskAgain(duel, enabled && !loading && !result.available && !botDuelRoom && pendingKey === null && duel.isGameActive !== false);
  const baseSections = isActive ? sectionsFor(duel, result) : [];
  const prompt = isActive && result.pending === "prompt" ? result.prompt : null;
  const me = duel.perspective.playerIndex;
  const rowTargets: HighlightTarget[] = rowHighlightTargets(baseSections, me);
  // Only what the panel lists right now glows: a card you could play once an
  // empty window is passed isn't shown (its effect may be spent by then — a
  // guess that misled more than it helped). Clicking it still continues first.
  const sections = baseSections;
  const optionCount = sections.reduce((total, section) => total + section.rows.length, 0) + (prompt ? 1 : 0);
  // Held for a running animation: the old rows stay up, disabled, with no frames.
  const highlightTargets: HighlightTarget[] = held ? [] : [...rowTargets, ...promptTargets(prompt, me)];

  useCardHighlights(duel, highlightTargets, isActive && !held ? hover : null);
  useExtraDeckHighlight(duel, !held && isActive && result.pending === "idle" && canSummonFromExtraDeck(result.options));
  // A GY / banished card with something to do (an effect, a Special Summon from there, a chain
  // response) lights its pile, like the Extra Deck (gold, the one glow colour).
  const pileTone: Tone = isActive && result.pending === "idle" ? "play" : "quick";
  usePileHighlight(duel, () => duel.fields[me]?.graveyard?.gameObject ?? null, !held && offeredPileCodes(isActive ? result : null, LOC_GRAVE).size > 0, pileTone);
  usePileHighlight(duel, () => duel.fields[me]?.banishedZone?.gameObject ?? null, !held && offeredPileCodes(isActive ? result : null, LOC_REMOVED).size > 0, pileTone);
  // The idle nudge (idle-nudge.ts): a bot duel, your turn, 20 s without a move -> what to press next.
  const allRows = sections.flatMap((s) => s.rows);
  const nextPhaseRowNow = sections.find((s) => s.title === "Next Phase")?.rows[0] ?? null;
  const passRowNow = allRows.find((r) => r.commandType === "Pass") ?? null;
  // A challenge that fails when its turn ends: nothing here may invite the player to end it.
  const endTurnFails = failsAtTurnEnd((duel.ygo?.options as { puzzle?: unknown } | undefined)?.puzzle);
  const onlyEndTurnLeft = endTurnFails && nextPhaseRowNow?.label === phaseLabel(YGODuelPhase.End);
  const nudgeText = botDuelRoom && !onlyEndTurnLeft && turnState.isPlayerClient && turnState.isLocalTurn && isActive && !held && !prompt
    ? idleNudgeText({
        phase: turnState.phase,
        pending: result.available ? result.pending : undefined,
        spaceLabel: (passRowNow ?? spaceRow(sections))?.label ?? null,
        nextPhaseLabel: nextPhaseRowNow?.label ?? null,
        playableCount: allRows.filter((r) => r.commandType !== "Pass" && r.commandType !== "Duel Phase").length,
      })
    : null;
  const idleNudge = useIdleFor(nudgeText !== null, `${turnState.turn}|${turnState.phase}|${result.available ? result.pending : "-"}|${optionCount}|${duel.ygo?.duelLog?.logs?.length ?? 0}`);
  // The first-turn nudge (first-turn-nudge.ts): a first-time player's "Your turn: do X", at once, until dismissed.
  // Answered: the question on screen stays closed until the engine's next one is here (on the bot's
  // turn that can take a minute), or a second tap would answer the next one unseen.
  const busy = pendingKey !== null || held || controller.answered;
  const { unread, answered, refused } = useUnread(resultSeq, isActive && !busy, setPressAgain);
  answeredRef.current = answered;
  const hintPhase = turnState.phase;
  // Not after an undo: passing the phase would be a new move, which drops what was undone and brings
  // the player back to where the undo started. Their own next move, or a redo to the end, ends that.
  const autoRow = enabled && isActive && !hasUndoneMoves(duel) ? autoAdvanceRow({
    botDuel: botDuelRoom,
    isPlayerClient: turnState.isPlayerClient,
    isLocalTurn: turnState.isLocalTurn,
    phase: hintPhase,
    pending: result.available ? result.pending : undefined,
    hasPrompt: !!prompt,
    busy: busy || !!duel.commands?.isBusy?.(),
    sections,
  }) : null;
  const chainRespond = isActive && result.available && result.pending === "chain" ? result.respond : null;
  const hintNow = enabled && isActive && !held && !autoRow && turnState.isPlayerClient && duel.isGameActive !== false
    ? turnHintFor({
        phase: hintPhase,
        pending: result.available ? result.pending : undefined,
        isLocalTurn: turnState.isLocalTurn,
        hasPrompt: !!prompt,
        nextPhaseLabel: nextPhaseRowNow?.label ?? null,
        canPass: !!passRowNow,
        passLabel: passRowNow?.label ?? null,
        chainLength: chainRespond?.chainLength,
        playedName: chainRespond
          ? publicChainTopName(chainRespond.chain, (duel.ygo?.duelLog?.logs ?? []) as ReadonlyArray<{ type?: string; id?: number }>, (code) => duel.ygo.state.getCardData(code)?.name, duel.ygo?.state?.chain ?? [])
          : null,
        botDuel: botDuelRoom,
        touch: isTouchPrimary(),
        endTurnFails,
      })
    : null;
  // The moment the banner goes away for: the rest of a turn's phase, or one window to pass (each
  // engine answer is a new one: two open windows in a row can look the same).
  const hintMoment = `${turnState.turn}|${hintPhase}|${hintNow?.kind ?? "-"}|${hintNow?.action === "pass" ? resultSeq : ""}`;
  // Guests and players new to bot duels: the bot duel's chain dialog answers Don't respond after 10 s.
  const [newToBotDuels] = useState(() => readNewToBotDuels(duel));
  const turnHint = useTurnHint(duel, { enabled, botDuel: botDuelRoom, hint: hintNow, momentKey: hintMoment, turn: turnState.turn });
  const autoKey = autoRow ? `${turnState.turn}|${hintPhase}|${autoRow.key}` : null;
  const autoDoneRef = useRef<string | null>(null);
  const autoActionRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!autoKey || autoDoneRef.current === autoKey) return;
    let timer: ReturnType<typeof setTimeout>;
    const pass = () => {
      const undoComing = (duel.serverActions?.undoAskedAt ?? 0) + UNDO_ANSWER_MS - Date.now();
      if (undoComing > 0) { timer = setTimeout(pass, undoComing); return; }
      autoDoneRef.current = autoKey;
      autoActionRef.current();
    };
    timer = setTimeout(pass, AUTO_ADVANCE_MS);
    return () => clearTimeout(timer);
  }, [autoKey, duel]);
  const coachOn = coach.available && coach.enabled;
  const coachKey = coachOn && isActive && !held ? decisionKey(result) : null;
  const coachHints = coachKey !== null ? coachHintsOf(result) : null;
  const coachPreview = coachKey !== null && coach.preview.status !== "idle" && coach.preview.key === coachKey ? coach.preview : null;
  const previewResult: CoachPreview | null = coachPreview?.status === "done" ? coachPreview.result : null;
  const chainTriggerKeys = triggerKeysOf(result);
  const coachChainTop = coachKey !== null ? opponentChainTop(result, duel.perspective.playerIndex) : null;
  // A card choice inside an effect: the coach's pick (the suggested line's, else the bot's clear pick).
  const coachPromptPick = coachOn && isActive && !held ? coachPickOf(result) : null;
  // The engine's check of each response (also in a window answering their summon: no chain yet).
  const coachResponses = coachKey !== null ? coachResponsesOf(result) : null;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const placement = usePanelPlacement(panelRef, isMobileLayout, isMasterDuelStyle(duel), { foldWhile: logOpen });

  // "Thinking…" on our plate (local-deciding.ts): a real engine question shown to us right now.
  const decisionOpen = localDecisionOpen({
    enabled,
    gameActive: duel.isGameActive !== false,
    isActive,
    busy,
    pending: result.available ? result.pending : null,
    promptShown: !!prompt && prompt !== answeredPrompt,
    respond: result.available && result.pending === "chain" ? result.respond : undefined,
    chainRows: result.available && result.pending === "chain" ? sections.reduce((n, s) => n + s.rows.filter((r) => r.commandType !== "Pass").length, 0) : 0,
    botDuel: botDuelRoom,
    isLocalTurn: turnState.isLocalTurn,
  });
  useEffect(() => {
    duel.events.dispatch(LOCAL_DECISION_EVENT, { open: decisionOpen });
  }, [duel, decisionOpen]);
  useEffect(() => () => duel.events.dispatch(LOCAL_DECISION_EVENT, { open: false }), [duel]);
  // What the other duelist is told (duel:deciding): every question that reached us, prompt or chain
  // window, never whether we can respond (relayDecisionOpen; chain stops decide what reaches us).
  const relayOpen = relayDecisionOpen({
    enabled,
    gameActive: duel.isGameActive !== false,
    isActive,
    busy,
    pending: result.available ? result.pending : null,
    promptShown: !!prompt && prompt !== answeredPrompt,
  });
  const relayCardName = relayOpen && prompt?.kind === "announceCard";
  useEffect(() => {
    duel.events.dispatch(RELAY_DECISION_EVENT, { open: relayOpen, ...(relayCardName ? { cardName: true } : {}) });
  }, [duel, relayOpen, relayCardName]);
  useEffect(() => () => duel.events.dispatch(RELAY_DECISION_EVENT, { open: false }), [duel]);

  // Used up by the next decision on screen (its dialog has read it by now: a child's effects run
  // first), and by the end of the turn.
  const choosing = pendingKey !== null;
  useEffect(() => {
    if (result.available && !choosing) byKeyboardRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultSeq]);
  useEffect(() => { byKeyboardRef.current = false; }, [turnState.turn]);

  if (!enabled) return null;

  const activePending = isActive ? result.pending : null;
  const chainLength = isActive && result.pending === "chain" ? result.respond.chainLength : undefined;
  const respondingTo = isActive && result.pending === "chain" ? chainTopName(duel, result.respond.chain) : undefined;
  const decision = { pending: activePending, isLocalTurn: turnState.isLocalTurn, chainLength };
  // A held prompt is the one thing the engine is waiting on — keep it on
  // screen even when the panel is collapsed. So is a chain window during the
  // opponent's turn: in a bot duel its turn is paused until you answer.
  // In the Master Duel style the question has its own dialog, so the panel can fold even then.
  const mustOpen = mustStayOpen(decision) && !isMasterDuelStyle(duel);
  const collapsed = placement.collapsed && !mustOpen;
  const feedback = assistFeedback({ pendingKey, error, collapsed });
  // The server says whether this is a bot duel (older servers: the duel's own option).
  const botDuel = !!(result as { botDuel?: boolean }).botDuel || !!(duel.ygo?.options as { botDuel?: unknown } | undefined)?.botDuel;
  // Not once answered or superseded (busy: a choice in flight, or the next answer held for the
  // bot's moves): the bot is playing again, so "the bot's turn is paused" would be stale.
  const waitingText = opponentWaitingText({ ...decision, botDuel, respondingTo, settled: busy });
  const statusText = isActive
    ? (sections.length === 0 && !prompt ? "No options right now." : null)
    : assistUnavailableReason({
      loading,
      gameActive: duel.isGameActive,
      isLocalTurn: turnState.isLocalTurn,
      hasPriority: turnState.hasPriority,
      opponentResponding,
      opponentName: duel.ygo.getField(1 - me)?.player?.name || undefined,
    });

  const send = (key: string, commandType: string, data: Record<string, unknown>) => {
    if (busy || !duel.assist) return;
    turnHint.commandSent();
    answered();
    forgetShown();
    setPendingKey(key);
    setError(null);
    setPressAgain(null);
    setHover(null);
    controller.choose({ commandType, data })
      .then((res) => {
        setTaken((n) => n + 1);
        // e.g. "Bot activated Ash Blossom & Joyous Spring in response to your Bonfire"
        if (Array.isArray(res?.notices) && res.notices.length) setNotice(res.notices.join(" · "));
      })
      .catch((err: unknown) => {
        refused();
        setAnsweredPrompt(null);
        // Most commonly "stale options" — the real engine's state moved on
        // between query and click. Not fatal: refresh() below re-syncs.
        duel.logger.warn("AssistedOptionsPanel", "choice rejected", (isCommandData(err) ? err.error : undefined) ?? err);
        setNameRefused(prompt?.kind === "announceCard");
        (isNoAnswer(err) ? setNotice : setError)(assistErrorMessage(err));
      })
      .finally(() => {
        setPendingKey(null);
        holdAfterChoice();
        refresh({ hold: true });
      });
  };
  const choose = (row: OptionRow) => { if (!unread()) send(row.key, row.commandType, row.data); };
  autoActionRef.current = () => { if (autoRow) send(autoRow.key, autoRow.commandType, autoRow.data); };
  const hintAction = () => {
    const hint = turnHint.shown;
    if (!hint || busy || unread()) return;
    if (hint.action === "next-phase" && nextPhaseRowNow) choose(nextPhaseRowNow);
    else if (hint.action === "pass" && passRowNow) choose(passRowNow);
    else if (hint.action === "end-turn") { turnHint.commandSent(); void endTurn(duel); }
  };
  chooseRowRef.current = (row) => {
    // send() ignores clicks while a move is still playing out: say so instead of doing nothing.
    if (busy) { setNotice("Wait for the current move to finish, then pick again."); return; }
    // A double-click on a card or a pick from its menu answers only a question that could be read, like
    // the rows and dialogs here. A drag is no second tap: it takes longer and says where it goes.
    if (!row.dragged && unread()) return;
    if (row.drop) controller.setDropIntent({ ...row.drop, at: Date.now() });
    byKeyboardRef.current = false;
    send(`card:${row.key}`, row.commandType, row.data);
  };
  const spaceTarget = prompt ? null : spaceRow(sections);
  spaceActionRef.current = () => {
    // A focused button already answers Space itself.
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement || focused instanceof HTMLSelectElement) return false;
    if (busy) return false;
    if (unread()) return true;
    if (prompt) {
      // "Activate …'s effect?" and the other yes/no questions: Space is Yes.
      if (prompt.kind === "yesNo" || prompt.kind === "effectYesNo") {
        respondPrompt("yes", { yes: 1 });
        return true;
      }
      // An effect's choice with exactly one answer (one card, one free zone).
      const answer = singlePromptAnswer(prompt);
      if (!answer) return false;
      respondPrompt("confirm", answer);
      return true;
    }
    const row = spaceRow(sections);
    if (!row) return false;
    choose(row);
    return true;
  };
  const respondPrompt = (key: string, data: PromptResponse, byDrop = false) => {
    if (busy || (!byDrop && unread())) return;
    setAnsweredPrompt(prompt);
    send(`prompt:${key}`, "Respond Prompt", data);
  };
  const promptPendingKey = pendingKey?.startsWith("prompt:") ? pendingKey.slice("prompt:".length) : null;

  // One row button, shared by the panel's lists and the Master Duel style chain dialog.
  // The interruptions they may hold now (for the preview's "may meet" tags), read once per render.
  let heldCache: HeldChance[] | null = null;
  const heldNow = () => (heldCache ??= liveHandTraps(coach.stats?.oppHandTraps, shownByOpp(duel, 1 - me)));
  // "% pick this" isn't fair in an open window offering one card or not responding (nothing on the
  // chain yet): the model barely saw the passes there, so it reads ~100% (Mulcharmy Fuwalos in their
  // Draw Phase, 2026-11-10). Shown where you choose between cards.
  // "Suggest my turn" with your options: your Main Phase 1 or 2, the coach on.
  const suggestHere = coachOn && isActive && result.available && result.pending === "idle" && turnState.isLocalTurn
    && (turnState.phase === "Main Phase 1" || turnState.phase === "Main Phase 2");
  const shareHintsFair = !(result.available && result.pending === "chain"
    && !(result.respond.chain?.length)
    && new Set(result.respond.activatable.map((a) => a.code)).size <= 1);
  // The coach's tags for an option ("players chose this", preview, response tips): the rows and the chain dialog.
  const coachTagsFor = (row: OptionRow): string[] => {
    if (coachKey === null) return [];
    const rowAction = { commandType: row.commandType, data: row.data };
    // The consequence first (what it does for you, what it stops), then the replay share.
    return [
      ...(row.commandType === "Activate" && (coachChainTop || coachResponses)
        ? responseTags(row.code, coachChainTop?.code ?? 0, coach.stats?.oppAnswers, responseFor(coachResponses, rowAction), (code) => duel.ygo.state.getCardData(code)?.name)
        : []),
      ...coachTags(rowAction, shareHintsFair ? coachHints : null, previewResult, previewResult ? heldNow() : null),
    ];
  };
  const renderRow = (row: OptionRow) => {
    const tags = coachTagsFor(row);
    return (
    <button
      key={row.key}
      className="ygo-card-item"
      disabled={busy}
      aria-busy={pendingKey === row.key}
      aria-keyshortcuts={row === spaceTarget ? "Space" : undefined}
      // detail 0: Enter or Space on the row, not a pointer.
      onClick={(e) => { byKeyboardRef.current = e.detail === 0; choose(row); }}
      onMouseEnter={() => setHover(row.code !== undefined ? { code: row.code, side: me, tone: row.tone, loc: typeof row.data?.loc === "number" ? row.data.loc : undefined } : null)}
      onMouseLeave={() => setHover(null)}
      onFocus={() => setHover(row.code !== undefined ? { code: row.code, side: me, tone: row.tone, loc: typeof row.data?.loc === "number" ? row.data.loc : undefined } : null)}
      onBlur={() => setHover(null)}
      style={{
        display: "flex", alignItems: "center", gap: 6, textAlign: "left", fontWeight: 600, fontSize: 13,
        ...(tags.length ? { flexWrap: "wrap" } : {}),
        ...(row.highlight ? { boxShadow: `inset 3px 0 0 ${TONE_CSS[row.tone ?? "play"]}` } : {}),
        // Keep the chosen row readable while the rest dim out.
        ...(pendingKey === row.key ? { opacity: 1 } : {}),
      }}
    >
      <span style={{ flexGrow: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.label}</span>
      {pendingKey === row.key && <span className="ygo-inline-spinner" aria-hidden="true" />}
      {row.count > 1 && <span style={{ opacity: 0.6, fontSize: 11 }}>×{row.count}</span>}
      {row.where && <span style={{ opacity: 0.55, fontSize: 10, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.04em" }}>{row.where}</span>}
      {row === spaceTarget && (
        <kbd className="ygo-key-hint" aria-hidden="true" title="Press Space" style={{ fontFamily: "inherit", fontSize: 10, fontWeight: 600, opacity: 0.6, padding: "1px 5px", borderRadius: 3, border: "1px solid currentColor" }}>Space</kbd>
      )}
      {tags.length > 0 && <CoachTags tags={tags} />}
    </button>
    );
  };

  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  // Master Duel style: the engine's question is a dialog over the board, not a panel row.
  // A card name always is: its search and cards need the room.
  const naming = prompt?.kind === "announceCard";
  const promptAsDialog = naming || isMasterDuelStyle(duel);
  // As the question itself says it: a card you can't see has no name (assist-prompt-view.tsx).
  const seesOpponentCards = !!duel.ygo?.options?.viewOpponentCards || !!duel.config?.options?.revealOpponentCards;
  const question = prompt ? promptTitle(promptAsSeen(prompt, seesOpponentCards, hiddenPromptCard(duel)), (code) => duel.ygo?.state?.getCardData(code)?.name, controller.cardToPlace) : null;
  const placeTitle = prompt?.kind === "place" ? question : null;
  // …and so is a chance to respond to something: the cards you can chain (glowing gold: the engine only lists responses here) and
  // Don't respond. That is after something happened: a link on the chain, a forced chain, or
  // the engine saying these cards answer the event (`responding`: a summon you could negate, an
  // optional "when summoned" trigger). An open game state ("Activate now", e.g. at every phase
  // change while you hold a hand trap) stays in the panel, so it never interrupts you.
  // In the bot's turn an open window is the dialog too: the bot is paused, waiting on you (chain-dialog-rule.ts).
  const chainWindow = chainDialogFor(isActive ? (result as Parameters<typeof chainDialogFor>[0]) : {}, { botDuel: botDuelRoom, isLocalTurn: turnState.isLocalTurn });
  // Gone once answered (busy: the choice in flight, then the board playing it out): a question you
  // already answered is never left on screen, disabled.
  const chainDialog = promptAsDialog && chainWindow.dialog && !busy && sections.length > 0 ? sections[0] : null;
  // "1 card can be chained · Your card would be chain link 2": the title's link is the effect
  // already on the chain, not the card a response would add.
  const chainDialogSubtitle = chainDialog
    ? [chainableText(chainDialog.rows), chainableText(chainDialog.rows) ? yourChainLinkText(chainLength) : null].filter(Boolean).join(" · ")
    : "";
  // One question, one box (DU-06): while a dialog asks it, the panel and the hint banner are not
  // shown as well. The panel comes back for what only it says (a notice, an error, a move in flight).
  const questionInDialog = !!chainDialog || (!!prompt && promptAsDialog && prompt !== answeredPrompt);
  // The card name window says itself why a name was refused.
  const panelHidden = questionInDialog && !notice && (naming || !feedback.error) && !feedback.working;
  // The effect on top of the chain, to read in the dialog. It is on the chain, so it is public.
  const answering = chainDialog && respondingTo && chainRespond ? answeringCard(duel, chainRespond.chain, respondingTo) : null;

  return (
    <>
    <PressAgain at={pressAgain} close={closePressAgain} />
    {chainDialog && (
      <ChainPromptDialog
        duel={duel}
        title={chainDialog.title}
        // A player still shown the hints reads what to do, not the link numbers.
        subtitle={turnHint.shown?.kind === "chain" ? CHAIN_HINT : chainDialogSubtitle}
        rows={chainDialog.rows}
        chainLength={chainLength}
        respondingTo={respondingTo}
        answering={answering}
        openWindow={chainWindow.open}
        // Not on a window an undo went back to: letting it continue would drop what can be redone.
        autoPassSeconds={newToBotDuels && !hasUndoneMoves(duel) ? AUTO_PASS_SECONDS : undefined}
        decisionId={resultSeq}
        countdownMemory={countdownMemoryRef}
        busy={busy}
        pendingKey={pendingKey}
        choose={choose}
        onHover={(row) => setHover(row?.code !== undefined ? { code: row.code, side: me, tone: row.tone, loc: typeof row.data?.loc === "number" ? row.data.loc : undefined } : null)}
        isTrigger={(row) => {
          const d = row.data as { loc?: unknown; seq?: unknown } | undefined;
          return row.code !== undefined && chainTriggerKeys.has(`${row.code}:${d?.loc}:${d?.seq}`);
        }}
        coach={coachKey !== null ? {
          tagsFor: coachTagsFor,
          keyNote: coachChainTop ? keyCardNote(coachChainTop.code, coach.stats?.oppAnswers) : null,
          answering: !!coachChainTop,
        } : undefined}
      />
    )}
    {/* Never over a card's menu or a dialog: it steps aside while one is open. A response window has
        its own box with its own button (the dialog, or the open panel): no second one here. */}
    {turnHint.shown && turnHint.shown.kind !== "chain" && !boardTaken && (
      <TurnHintBanner hint={turnHint.shown} busy={busy} onAction={hintAction} onDismiss={() => { turnHint.dismiss(); setNotice(HINTS_OFF_TEXT); }} />
    )}
    {/* The card name window keeps its search while the name is sent: a refused one brings it back. */}
    {prompt && promptAsDialog && (prompt !== answeredPrompt || (naming && choosing)) && (
      // A zone choice is answered on the board (the zones glow): one slim line at the top with
      // Cancel and the zone list, instead of the full dialog, which covered the very zones to click.
      <MdPromptDialog label={(naming ? question : placeTitle) ?? "Your choice"} hidden={prompt === answeredPrompt} resetKey={promptKey(prompt)} focusFirst={byKeyboardRef.current} onKeyboardUse={() => { byKeyboardRef.current = true; }} className={placeTitle ? "ygo-md-prompt-compact" : naming ? "ygo-md-prompt-name" : undefined}>
        <PromptView
          key={naming ? `${taken}|${promptKey(prompt)}` : promptKey(prompt)}
          duel={duel}
          prompt={prompt}
          busy={busy}
          pendingKey={promptPendingKey}
          respond={respondPrompt}
          onHover={setHover}
          coachPick={coachPromptPick}
          error={nameRefused ? error : null}
          onGone={refresh}
          inDialog
        />
      </MdPromptDialog>
    )}
    {/* Always there, so a screen reader reads each question as it comes up, wherever the focus is. */}
    <div role="status" className="ygo-visually-hidden">{prompt !== answeredPrompt ? question : null}</div>
    {panelHidden && waitingText && <div role="status" aria-live="assertive" className="ygo-visually-hidden">{waitingText}</div>}
    <div
      ref={panelRef}
      className="ygo-card-menu ygo-assisted-options-panel"
      hidden={panelHidden}
      style={{
        ...(panelHidden ? { display: "none" } : {}),
        ...placement.style,
        width: isMobileLayout && collapsed ? "auto" : 230,
        maxWidth: "calc(100% - 24px)",
        gap: 6,
      }}
      role="presentation"
      onClick={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onMouseMove={stop}
      onWheel={stop}
    >
      <div
        onPointerDown={placement.onHeaderPointerDown}
        onDoubleClick={placement.resetPosition}
        title="Drag to move · double-click to dock back"
        style={{ display: "flex", alignItems: "center", gap: 6, cursor: "grab", userSelect: "none", touchAction: "none" }}
      >
        <span style={{ opacity: 0.4, fontSize: 12, letterSpacing: "-2px" }}>⋮⋮</span>
        <span style={{ flexGrow: 1, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", opacity: 0.55, whiteSpace: "nowrap" }}>
          {assistPanelTitle(decision)}{collapsed && optionCount > 0 ? ` (${optionCount})` : ""}
        </span>
        {!mustOpen && <button
          onPointerDown={stop}
          // A click doesn't leave focus here, or Space (the panel's Continue / Next Phase) would
          // press this button again and fold the panel.
          onMouseDown={keepFocusOff}
          onClick={placement.toggleCollapsed}
          aria-label={collapsed ? "Expand options" : "Collapse options"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand" : "Collapse"}
          // A finger-sized target on phones (the old 14px arrow was hard to hit).
          style={{
            background: "none", border: "none", color: "inherit", cursor: "pointer", opacity: 0.8, lineHeight: 1,
            ...(isMobileLayout
              ? { minWidth: 44, minHeight: 44, margin: "-12px -10px -12px -4px", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center" }
              : { padding: "0 2px", fontSize: 14 }),
          }}
        >
          {collapsed ? "▸" : "▾"}
        </button>}
      </div>
      {statusText && (!collapsed || !isActive) && (
        <div
          role="status"
          aria-live="polite"
          style={{
            fontSize: 12, opacity: 0.75, lineHeight: 1.35,
            // Collapsed, it's a one-line chip; expanded, the full sentence.
            ...(collapsed ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 200 } : {}),
          }}
        >
          {statusText}
        </div>
      )}
      {idleNudge && nudgeText && !turnHint.shown && (
        <div
          role="status"
          aria-live="polite"
          data-testid="assist-idle-nudge"
          style={{
            fontSize: 12, fontWeight: 600, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4,
            background: "rgba(96, 165, 250, 0.18)", borderLeft: "3px solid rgb(96, 165, 250)",
          }}
        >
          {nudgeText}
        </div>
      )}
      {waitingText && !questionInDialog && (
        <div
          role="status"
          aria-live="assertive"
          style={{
            fontSize: 12, fontWeight: 600, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4,
            background: "rgba(255, 201, 60, 0.2)", borderLeft: `3px solid ${HIGHLIGHT_CSS}`,
          }}
        >
          {waitingText}
        </div>
      )}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          style={{
            fontSize: 12, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4,
            background: "rgba(255, 201, 60, 0.14)", borderLeft: `3px solid ${HIGHLIGHT_CSS}`,
          }}
        >
          {notice}
        </div>
      )}
      {feedback.working && (
        <div role="status" aria-live="polite" aria-busy="true" style={{ fontSize: 12, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4, background: "rgba(96, 165, 250, 0.16)", borderLeft: "3px solid rgb(96, 165, 250)", display: "flex", alignItems: "center", gap: 6 }}>
          <span className="ygo-inline-spinner" aria-hidden="true" />
          {feedback.working}
        </div>
      )}
      {feedback.error && (
        <div
          role="alert"
          style={{
            fontSize: 12, lineHeight: 1.35, padding: "5px 8px", borderRadius: 4,
            background: "rgba(220, 38, 38, 0.18)", borderLeft: "3px solid rgb(239, 68, 68)", color: "#fecaca",
          }}
        >
          {feedback.error}
        </div>
      )}
      {prompt && !promptAsDialog && (
        <PromptView
          key={promptKey(prompt)}
          duel={duel}
          prompt={prompt}
          busy={busy}
          pendingKey={promptPendingKey}
          respond={respondPrompt}
          onHover={setHover}
          coachPick={coachPromptPick}
        />
      )}
      {!collapsed && !chainDialog && coachKey !== null && (canPreview(result) || suggestHere) && sections.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {suggestHere && <CoachSuggestButton duel={duel} coach={coach} turn={turnState.turn} />}
          {canPreview(result) && (
            <CoachPreviewButton
              status={coachPreview?.status ?? "idle"}
              onPreview={() => { void duel.coachController.preview(coachKey); }}
            />
          )}
        </div>
      )}
      {!collapsed && !chainDialog && sections.map((section) => {
        const foldable = section.rows.length > GROUP_COLLAPSE_AT;
        const open = !foldable || openGroups.has(section.title);
        return (
        <div key={section.title} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            role={foldable ? "button" : undefined}
            tabIndex={foldable ? 0 : undefined}
            aria-expanded={foldable ? open : undefined}
            onClick={foldable ? () => toggleGroup(section.title) : undefined}
            onKeyDown={foldable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleGroup(section.title); } } : undefined}
            style={{ fontSize: 11, fontWeight: 600, opacity: 0.55, display: "flex", alignItems: "center", gap: 5, marginTop: 2, cursor: foldable ? "pointer" : undefined }}
          >
            {[...new Set(section.rows.filter((r) => r.highlight).map((r) => r.tone ?? "play"))].slice(0, 1).map((tone) => (
              <span key={tone} title={TONE_TITLE[tone]} style={{ width: 7, height: 7, borderRadius: "50%", background: TONE_CSS[tone], display: "inline-block" }} />
            ))}
            {section.title}
            {foldable && <span style={{ marginLeft: "auto", fontWeight: 500 }}>{open ? "▾" : `(${section.rows.length}) ▸`}</span>}
          </div>
          {open && section.rows.map((row) => renderRow(row))}
        </div>
        );
      })}
      {/* Chain stops live on the chain button with the bottom-right buttons (chain-stops-button.tsx). */}
    </div>
    </>
  );
}

/** The card on top of the chain with the text of the effect it activated (the log says which), to read before answering it. */
function answeringCard(duel: YGODuel, chain: ReadonlyArray<{ code: number; desc?: string }> | undefined, name: string) {
  const top = chain?.[chain.length - 1];
  const card = top?.code ? duel.ygo?.state?.getCardData(top.code) : undefined;
  if (!top || !card) return null;
  const logs = (duel.ygo?.duelLog?.logs ?? []) as ReadonlyArray<{ type?: string; id?: number; zone?: string; originZone?: string }>;
  const activation = [...logs].reverse().find((l) => l.type === "Activate" && l.id === top.code);
  const scale = isScaleDesc(top.desc);
  const text = activatedEffectText(card, { zone: activation?.zone, originZone: activation?.originZone, effect: scale ? undefined : { desc: top.desc } });
  return text ? { name, text, scale } : null;
}

/** The coach's tags under an option ("players chose this 62%", "them −1850 LP", "opens Garunix"). */
export function CoachTags({ tags }: { tags: string[] }) {
  return (
    <span className="ygo-coach-tags" style={{ flexBasis: "100%", display: "flex", flexWrap: "wrap", gap: 4 }}>
      {tags.map((tag) => (
        <span key={tag} title={isShareTag(tag) ? SHARE_SOURCE : undefined} style={{ fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 999, background: "rgba(96, 165, 250, 0.2)", color: "#bfdbfe", whiteSpace: "normal", lineHeight: 1.3 }}>{tag}</span>
      ))}
    </span>
  );
}

/** "Preview": asks the coach what each Attack / Activate here leads to (once per decision). */
/** Where the duel is (its log length): a line found for an earlier board is asked again. */
const duelMark = (duel: YGODuel) => duel.ygo?.duelLog?.logs?.length ?? 0;

/** "Suggest my turn": the coach's line for this turn from here (it goes to the chat). */
export function CoachSuggestButton({ duel, coach, turn }: { duel: YGODuel; coach: ReturnType<typeof useCoach>; turn: number }) {
  const s = coach.suggest;
  const mark = duelMark(duel);
  const loading = s.status === "loading";
  const done = s.status === "done" && s.turn === turn && (s.mark === undefined || s.mark === mark) ? s.result : null;
  return (<>
    <button
      type="button"
      className="ygo-card-item"
      disabled={loading || !!done?.available}
      aria-busy={loading}
      onMouseDown={keepFocusOff}
      onClick={() => { void duel.coachController.suggest(turn, mark); }}
      title={done?.available ? "The line is in the chat" : "The coach finds a line for this turn from here (in the chat)"}
      style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, flex: "1 1 auto" }}
    >
      <span style={{ flexGrow: 1, textAlign: "left" }}>{loading ? "Thinking…" : done?.available ? "Line in chat" : "Suggest my turn"}</span>
      {loading && <span className="ygo-inline-spinner" aria-hidden="true" />}
    </button>
    {done && !done.available && <div role="status" style={{ fontSize: 11, opacity: 0.75, flexBasis: "100%" }}>{done.reason}</div>}
  </>);
}

export function CoachPreviewButton({ status, onPreview }: { status: "idle" | "loading" | "retry" | "done"; onPreview(): void }) {
  if (status === "done") {
    return <div role="status" style={{ fontSize: 11, opacity: 0.7 }}>Coach preview on your Attack / Activate options.</div>;
  }
  const loading = status === "loading";
  return (<>
    {status === "retry" && <div role="status" style={{ fontSize: 11, opacity: 0.7 }}>No preview yet. Try again in a moment.</div>}
    <button
      type="button"
      className="ygo-card-item"
      disabled={loading}
      aria-busy={loading}
      onMouseDown={keepFocusOff}
      onClick={onPreview}
      title="What each Attack / Activate leads to"
      style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}
    >
      <span style={{ flexGrow: 1, textAlign: "left" }}>{loading ? "Previewing…" : status === "retry" ? "Try again" : "Preview"}</span>
      {loading && <span className="ygo-inline-spinner" aria-hidden="true" />}
    </button>
  </>);
}
