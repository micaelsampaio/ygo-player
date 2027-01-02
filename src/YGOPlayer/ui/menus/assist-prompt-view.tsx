/**
 * Assisted Mode's "Your choice" section: the effect prompt the engine is
 * holding for the human, answered from the panel or on the field.
 */
import { hiddenPromptCard } from "../../domain/readable-card";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pickTag, type CoachPick } from "../../domain/coach";
import { createPortal } from "react-dom";
import * as THREE from "three";
import type { YGODuel } from "../../core/YGODuel";
import { HIGHLIGHT_CSS, PICK_CSS } from "../../game/meshes/highlight-frame";
import { useFieldSelection } from "./field-selection";
import { heldPromptCancellable, useCancelHeldPlay } from "./cancel-held-play";
import { EnginePlace, pickZone, placeToYgoZone, samePlace, ZoneHighlight, zoneHighlights } from "../assist-zones";
import { PileChoicePopup } from "./pile-choice/PileChoicePopup";
import { quickActionEnabled } from "../quick-action";
import { pileTabs, reopenLabel, usesPilePicker } from "./pile-choice/pile-choice";
import { ndcToContainer, positionGlyph, shortPositionLabel } from "../field-overlay";
import {
  CardRefData, PromptData, PromptResponse, candidateWhere, isSelectionValid, onlyCardAnswer, optionLabel, toggleSelection,
  groupCandidates, positionChoices, promptSubtitle, promptTitle, toggleGroupSelection, LOC_HAND, LOC_MZONE as LOC_M, LOC_SZONE as LOC_S,
  decodeDescription, doubleClickPosition, doublePickAnswer, hiddenCardName, promptAsSeen, type CandidateGroup,
} from "../assist-prompt";
import type { PromptDoublePickTarget } from "../../core/YGOAssistController";
import { findCardObjects, type HighlightTarget } from "./assist-highlights";
import { dropPlaceAnswer, dropPositionAnswer } from "../../domain/hand-drag";
import { promptOptionLabel } from "../../domain/assist-option-label";
import { groupByLocation, PROMPT_KEYWORDS } from "./prompt-dialog/prompt-dialog";
import { CardThumbGroups, DECLINES, KeyHint, MdButton, MdFooter, PromptQuestion, type ThumbView } from "./prompt-dialog/PromptDialog";
import { NameCardPicker } from "./name-card/NameCardPicker";
import { steadyOrder } from "../../domain/prompt-purpose";
import { applyImageFallback, cardImageFallbacks, listImageUrl } from "../card-image-fallback";

/**
 * The panel's container (its offsetParent), found from an element rendered
 * inside the panel — where overlays that must show even with the panel
 * collapsed or moved away are portaled to.
 */
function useOffsetParentContainer<T extends HTMLElement>() {
  const probeRef = useRef<T | null>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // The options panel, or (Master Duel style) the choice dialog over the board: both sit in the
    // board's overlay, which is where the pile view and the position picker are drawn.
    const panel = probeRef.current?.closest(".ygo-assisted-options-panel, .ygo-assist-prompt-dialog") as HTMLElement | null;
    // offsetParent is null for an element that isn't laid out: fall back to the parent it sits in.
    setContainer((panel?.offsetParent as HTMLElement | null) ?? panel?.parentElement ?? null);
  }, []);
  return [probeRef, container] as const;
}

const CANCEL_LABEL = <span>Cancel<KeyHint> (Esc)</KeyHint></span>;
const YES_LABEL = <span>Yes<KeyHint> (Space)</KeyHint></span>;

/** Answers the prompt. `byDrop`: a card dropped from the hand answers it, not a tap on the question. */
type PromptRespond = (key: string, data: PromptResponse, byDrop?: boolean) => void;

/** A button in the "Your choice" section — same look as the option rows. */
function ChoiceButton({ label, keys, where, onClick, disabled, busy, selected, highlight, onHover }: {
  label: ReactNode;
  /** The key that presses it, for a screen reader (aria-keyshortcuts). */
  keys?: string;
  where?: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  highlight?: boolean;
  onHover?: (on: boolean) => void;
}) {
  return (
    <button
      className="ygo-card-item"
      type="button"
      disabled={disabled}
      aria-busy={busy}
      aria-pressed={selected}
      aria-keyshortcuts={keys}
      onClick={onClick}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      style={{
        display: "flex", alignItems: "center", gap: 6, textAlign: "left", fontWeight: 600, fontSize: 13,
        // Choices are green (PICK), like their frames on the board.
        ...(highlight ? { boxShadow: `inset 3px 0 0 ${PICK_CSS}` } : {}),
        ...(selected ? { background: "rgba(52, 211, 153, 0.22)", outline: `1px solid ${PICK_CSS}` } : {}),
        ...(busy ? { opacity: 1 } : {}),
      }}
    >
      {selected !== undefined && <span aria-hidden="true" style={{ width: 12, opacity: selected ? 1 : 0.35 }}>{selected ? "✓" : "○"}</span>}
      <span style={{ flexGrow: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      {busy && <span className="ygo-inline-spinner" aria-hidden="true" />}
      {where && <span style={{ opacity: 0.55, fontSize: 10, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.04em" }}>{where}</span>}
    </button>
  );
}

/**
 * A held zone prompt (SELECT_PLACE) is answered on the field: every free zone
 * glows with the same pulsing frame the free-form "choose a zone" uses
 * (ActionCardSelection — steady under prefers-reduced-motion) and a click on
 * one answers it. A click beside them leaves the question open (field-selection.ts).
 * Cleared once the prompt is answered or goes away.
 */
function useFieldZoneSelection(duel: YGODuel, zones: ZoneHighlight[], enabled: boolean, onPick: (place: EnginePlace) => void) {
  useFieldSelection(duel, zones.map((z) => ({ zone: z.zone, value: z.place })), zones.map((z) => z.zone).join(","), {
    selectionType: "zone",
    enabled,
    onPick,
  });
}

/**
 * A card prompt answered on the field: the candidates that are on the board
 * are picked by clicking the card itself (the target of "destroy 1 card on
 * the field", a Tribute, a material), as in a manual duel — each click is
 * that candidate's choice. The panel list stays as the fallback.
 */
function useFieldCardSelection(duel: YGODuel, targets: Array<{ index: number; zone: string }>, enabled: boolean, onPick: (index: number) => void) {
  useFieldSelection(duel, targets.map((t) => ({ zone: t.zone, value: t.index })), targets.map((t) => `${t.index}@${t.zone}`).join(","), {
    selectionType: "card",
    enabled,
    onPick,
  });
}

/** The zone prompt's part of "Your choice": pick on the field; the list is a collapsed fallback. */
function PlaceChoice({ duel, prompt, busy, pendingKey, respond, inDialog = false }: {
  duel: YGODuel;
  prompt: PromptData;
  busy: boolean;
  pendingKey: string | null;
  respond: PromptRespond;
  inDialog?: boolean;
}) {
  const [picked, setPicked] = useState<EnginePlace[]>([]);
  const need = prompt.count || 1;
  const { onField, offField } = zoneHighlights(prompt, duel.perspective.playerIndex, picked);
  // With nothing to click on the field, the list is the only way to answer.
  const [listOpen, setListOpen] = useState(onField.length === 0);

  const pick = (place: EnginePlace, byDrop = false) => {
    const result = pickZone(prompt, picked, place);
    if (result.done) respond(`zone:${place.player}:${place.loc}:${place.seq}`, result.data, byDrop);
    else setPicked(result.picked);
  };
  // A card just dropped on a zone from the hand: that zone is the answer (when the engine offers it).
  const dropPlace = picked.length === 0
    ? dropPlaceAnswer(prompt, duel.assistController.dropIntent, duel.perspective.playerIndex, Date.now())
    : null;
  const dropPlaceKey = dropPlace ? `${dropPlace.player}:${dropPlace.loc}:${dropPlace.seq}` : "";
  useEffect(() => {
    if (!dropPlace || busy) return;
    duel.assistController.markDropPlaced();
    pick(dropPlace, true);
    // dropPlaceKey is dropPlace's identity (rebuilt every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropPlaceKey, busy]);
  useFieldZoneSelection(duel, onField, !busy && !dropPlace, pick);
  const listed = [...onField.map((z) => ({ ...z.place, label: z.label })), ...offField];
  // A bot duel: Esc / right-click / Cancel take the play back (the server's undo) before any zone is picked.
  const cancellable = heldPromptCancellable(duel, prompt) && picked.length === 0;
  const cancel = useCancelHeldPlay(duel, cancellable && !busy);

  return <>
    {need > 1 && (
      <div style={{ fontSize: 12, opacity: 0.75 }}>{`Picked ${picked.length} of ${need}`}</div>
    )}
    {busy && pendingKey?.startsWith("zone:") && (
      <div style={{ fontSize: 12, opacity: 0.75, display: "flex", alignItems: "center", gap: 6 }}>
        <span className="ygo-inline-spinner" aria-hidden="true" /> Placing…
      </div>
    )}
    {picked.length > 0 && (
      <ChoiceButton label="Clear picks" disabled={busy} onClick={() => setPicked([])} />
    )}
    <button
      type="button"
      className="ygo-place-list-toggle"
      onClick={() => setListOpen((open) => !open)}
      aria-expanded={listOpen}
      aria-label={inDialog ? "Pick the zone from a list" : undefined}
      style={inDialog ? undefined : { background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px 0", fontSize: 11, opacity: 0.6, textAlign: "left" }}
    >
      {listOpen ? "▾" : "▸"} {inDialog ? "List" : "Pick from a list"}
    </button>
    {listOpen && <div className="ygo-place-list" role="group" aria-label="Zones" style={{ display: "flex", flexDirection: "column", gap: 4 }}>{listed.map((z) => {
      const key = `zone:${z.player}:${z.loc}:${z.seq}`;
      const place = { player: z.player, loc: z.loc, seq: z.seq };
      return (
        <ChoiceButton
          key={key}
          label={z.label}
          disabled={busy}
          busy={pendingKey === key}
          selected={need > 1 ? picked.some((p) => samePlace(p, place)) : undefined}
          onClick={() => pick(place)}
        />
      );
    })}</div>}
    {cancellable && (inDialog
      ? <button type="button" {...DECLINES} className="ygo-place-cancel" disabled={busy} aria-keyshortcuts="Escape" onClick={cancel}>{CANCEL_LABEL}</button>
      : <ChoiceButton label={CANCEL_LABEL} keys="Escape" disabled={busy} onClick={cancel} />)}
  </>;
}

/** Where the position buttons go: the card itself when it's on the board
 * (hand / field), else the middle of the viewer's Monster Zones, where it
 * is about to land (a card summoned from the Extra Deck, GY…). */
function positionAnchor(duel: YGODuel, code: number | undefined): THREE.Vector3 | null {
  const me = duel.perspective.playerIndex;
  const card = code !== undefined ? findCardObjects(duel, me, code)[0] ?? null : null;
  if (card) return card.getWorldPosition(new THREE.Vector3());
  const zones = duel.fields[me]?.monsterZone ?? [];
  const middle = zones[Math.floor(zones.length / 2)];
  return middle ? middle.position.clone() : null;
}

/**
 * The position prompt answered on the field: one button per allowed
 * position (ATK upright / DEF sideways / face-down hatched) floating next
 * to the card, in the panel's container (so it shows even with the panel
 * collapsed or moved away). `fallback` (the same choices as buttons) shows only
 * while the card can't be placed on screen — never both.
 * Follows the card (re-projected a few times a second: hand re-fans, window resizes).
 */
function PositionFieldChoice({ duel, prompt, busy, pendingKey, respond, fallback, inDialog }: {
  duel: YGODuel;
  prompt: PromptData;
  busy: boolean;
  pendingKey: string | null;
  respond: PromptRespond;
  fallback: ReactNode;
  inDialog?: boolean;
}) {
  const [probeRef, container] = useOffsetParentContainer<HTMLSpanElement>();
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const choices = positionChoices(prompt.positions);

  useEffect(() => {
    if (!container) return;
    const update = () => {
      const anchor = positionAnchor(duel, prompt.code);
      const canvas = duel.core.renderer.domElement;
      const next = anchor ? ndcToContainer(anchor.project(duel.core.camera), canvas.getBoundingClientRect(), container.getBoundingClientRect()) : null;
      setPoint((prev) => (prev && next && Math.abs(prev.x - next.x) < 1 && Math.abs(prev.y - next.y) < 1 ? prev : next));
    };
    update();
    const timer = setInterval(update, 150);
    return () => clearInterval(timer);
  }, [duel, container, prompt.code]);

  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  const overlay = container && point && choices.length > 0 ? createPortal(
    <div
      className="ygo-card-menu ygo-assisted-position-choice"
      role="group"
      aria-label="Choose a position"
      onClick={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onMouseMove={stop}
      onWheel={stop}
      style={{
        position: "absolute", left: point.x, top: point.y, transform: "translate(-50%, calc(-100% - 12px))",
        flexDirection: "row", width: "auto", gap: 6, padding: 6, zIndex: 111,
        boxShadow: `0 0 0 1px ${PICK_CSS}, 0 4px 14px rgba(0, 0, 0, 0.45)`,
      }}
    >
      {choices.map(({ position, label }) => {
        const key = `position:${position}`;
        const glyph = positionGlyph(position);
        return (
          <button
            key={position}
            className="ygo-card-item"
            type="button"
            title={label}
            aria-label={label}
            disabled={busy}
            aria-busy={pendingKey === key}
            onClick={() => respond(key, { position })}
            style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, minWidth: 52, padding: "6px 8px", fontSize: 12, fontWeight: 700, boxShadow: `inset 0 0 0 1px ${PICK_CSS}` }}
          >
            <span
              aria-hidden="true"
              style={{
                width: glyph.sideways ? 22 : 16, height: glyph.sideways ? 16 : 22, borderRadius: 2,
                border: `2px solid ${HIGHLIGHT_CSS}`,
                background: glyph.faceDown
                  ? `repeating-linear-gradient(45deg, ${HIGHLIGHT_CSS} 0 2px, transparent 2px 5px)`
                  : "rgba(255, 201, 60, 0.25)",
              }}
            />
            {pendingKey === key ? <span className="ygo-inline-spinner" aria-hidden="true" /> : shortPositionLabel(position)}
          </button>
        );
      })}
    </div>,
    container,
  ) : null;

  // In the board dialog the picker is the chooser: the dialog steps aside while it shows.
  return <>
    <span ref={probeRef} hidden />
    {overlay}
    {overlay ? inDialog && <span data-board-chooser-open hidden /> : fallback}
  </>;
}

/** How long a click is remembered as the possible first half of a double-click. */
const DOUBLE_CLICK_MEMORY_MS = 600;

/**
 * "Your choice": an effect prompt the engine is holding for the human (which
 * card to pick, which monster to Tribute, yes/no, an option, a position, a
 * zone). Answers with a 'Respond Prompt' choose.
 */
export function PromptView({ duel, prompt: sentPrompt, busy, pendingKey, respond, onHover, inDialog = false, coachPick = null, error = null, onGone = () => undefined }: {
  duel: YGODuel;
  prompt: PromptData;
  /** The Duel Coach's pick for this card choice (tags the card), or null. */
  coachPick?: CoachPick | null;
  /** A card name: why the last one did not count, and what to do once the server has no such question any more. */
  error?: string | null;
  onGone?: () => void;
  busy: boolean;
  pendingKey: string | null;
  respond: PromptRespond;
  onHover: (target: HighlightTarget | null) => void;
  /** Shown as the choice dialog over the board (Master Duel style): a pile choice is made in the
   * pile view only, so the dialog drops its own list and hides while the pile view is open. */
  inDialog?: boolean;
}) {
  // A card the player can't see (the opponent's Set card, hand, Deck) is shown as a card back,
  // even if the server named it: only a duel that shows the opponent's cards names them.
  const seesOpponentCards = !!duel.ygo?.options?.viewOpponentCards || !!duel.config?.options?.revealOpponentCards;
  const prompt = useMemo(() => promptAsSeen(sentPrompt, seesOpponentCards, hiddenPromptCard(duel)), [duel, sentPrompt, seesOpponentCards]);
  const [selected, setSelected] = useState<number[]>([]);
  // A choice from a pile (Deck, GY, banished, Extra Deck) opens in a pile
  // view by itself; closing it only minimizes it (the button below reopens it).
  // One real answer (one card to pick, every candidate the same card): a single button answers it.
  const only = onlyCardAnswer(prompt);
  // A choice from the Deck / GY / banished / Extra Deck still opens its pile view (even with one
  // real answer); the dialog then shows one Choose button instead of a list plus Confirm.
  const pilePicker = usesPilePicker(prompt);
  const [pickerOpen, setPickerOpen] = useState(pilePicker);
  const [probeRef, pickerContainer] = useOffsetParentContainer<HTMLDivElement>();
  const nameOf = (code: number) => duel.ygo?.state?.getCardData(code)?.name;
  // Code 0: a card hidden from you (an opponent's hand or Set card).
  const cardName = (code: number, ref?: CardRefData) => (code === 0 ? (ref ? hiddenCardName(ref) : "Hidden card") : nameOf(code) ?? `#${code}`);
  const me = duel.perspective.playerIndex;
  // With its location: hovering a Deck (or GY…) candidate must not frame a copy of the same card
  // that happens to be in your hand or on the field. Green, like every choice.
  const hoverFor = (c: CardRefData) => (on: boolean) =>
    onHover(on ? { code: c.code, side: c.ctrl === prompt.player ? me : 1 - me, loc: c.loc, tone: "pick" } : null);
  const title = promptTitle(prompt, nameOf, duel.assistController.cardToPlace);
  const subtitle = promptSubtitle(prompt, nameOf);
  const candidates = prompt.candidates ?? [];
  const onBoard = (c: CardRefData) => (c.loc & (LOC_HAND | LOC_M | LOC_S)) !== 0;

  // Candidates on the field are also picked by clicking the card there.
  const cardPrompt = prompt.kind === "card" || prompt.kind === "tribute" || prompt.kind === "unselectCard";
  const fieldTargets = cardPrompt
    ? candidates.flatMap((c, index) => {
      if (!(c.loc & (LOC_M | LOC_S)) || (prompt.kind !== "unselectCard" && selected.includes(index))) return [];
      const zone = placeToYgoZone({ player: c.ctrl, loc: c.loc & LOC_M ? LOC_M : LOC_S, seq: c.seq }, prompt.player, me);
      return zone ? [{ index, zone }] : [];
    })
    : [];
  // The selection as of the last click (state lags a render), and what it was before the click
  // that may be the first of a double-click (doublePickAnswer toggles once from there).
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const select = (next: number[]) => { selectedRef.current = next; setSelected(next); };
  const gestureRef = useRef<{ key: string | number; before: number[]; at: number } | null>(null);
  const noteClick = (key: string | number) => {
    const g = gestureRef.current;
    const now = Date.now();
    // The second click of a double-click keeps the first one's "before".
    if (g && g.key === key && now - g.at <= DOUBLE_CLICK_MEMORY_MS) return;
    gestureRef.current = { key, before: selectedRef.current, at: now };
  };
  const beforeGesture = (key: string | number) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    return g && g.key === key && Date.now() - g.at <= DOUBLE_CLICK_MEMORY_MS ? g.before : selectedRef.current;
  };
  const pickOnField = (index: number) => {
    if (prompt.kind === "unselectCard") { respond(`pick:${index}`, { index }); return; }
    // One card to choose: clicking it is the answer. Several: it's one of the picks (then Confirm).
    if ((prompt.max ?? 1) <= 1 && (prompt.min ?? 1) <= 1) { respond("confirm", { indices: [index] }); return; }
    noteClick(index);
    select(toggleSelection(prompt, selectedRef.current, index));
  };
  /** A double-click on a candidate (board card or dialog thumbnail): pick it, confirm when that completes the choice. */
  const doublePick = (pick: number | CandidateGroup, key: string | number) => {
    if (busy) return;
    const answer = doublePickAnswer(prompt, beforeGesture(key), pick);
    select(answer.selected);
    if (answer.confirm) respond("confirm", { indices: answer.selected });
  };
  useFieldCardSelection(duel, fieldTargets, !busy && !(pilePicker && pickerOpen), pickOnField);
  // A bot duel: Esc / right-click / Cancel take the play back through the server's undo — not when
  // the engine has its own cancel, not for a zone (PlaceChoice has its own), and not while the
  // pile view is open (its Escape minimizes it; the cancel comes back once it's minimized).
  const heldCancel = prompt.kind !== "place" && heldPromptCancellable(duel, prompt) && !(pilePicker && pickerOpen);
  const cancelHeld = useCancelHeldPlay(duel, heldCancel && !busy);
  // …and candidates in the hand by clicking the card in the hand (they have
  // the yellow frame): the click picks it instead of opening its menu.
  const handPickRef = useRef<(player: number, code: number) => boolean>(() => false);
  handPickRef.current = (player, code) => {
    if (!cardPrompt || busy || (pilePicker && pickerOpen)) return false;
    const matches = candidates
      .map((c, index) => ({ c, index }))
      .filter(({ c }) => (c.loc & LOC_HAND) !== 0 && c.code === code && (c.ctrl === prompt.player ? me : 1 - me) === player);
    if (matches.length === 0) return false;
    // Copies of a card in the hand are the same choice: take one not picked yet.
    pickOnField((matches.find((m) => !selected.includes(m.index)) ?? matches[0]).index);
    return true;
  };
  useEffect(() => {
    return duel.assistController.setHandPick((player: number, code: number) => handPickRef.current(player, code));
  }, [duel]);
  // A double-click on a board card (ui/quick-action.ts): a candidate is picked (and confirmed when
  // that completes the choice); the card a position question is about takes face-up Attack.
  const doublePickRef = useRef<(target: PromptDoublePickTarget) => boolean>(() => false);
  doublePickRef.current = (target) => {
    if (prompt.kind === "position") {
      if (target.code !== prompt.code) return false;
      const position = doubleClickPosition(prompt.positions);
      if (position === null) return false;
      duel.actionManager.clearAction();
      duel.events.dispatch("clear-ui-action");
      if (!busy) respond(`position:${position}`, { position });
      return true;
    }
    if (!cardPrompt || (pilePicker && pickerOpen)) return false;
    let index: number | undefined;
    const g = gestureRef.current;
    if (target.kind === "zone") {
      index = candidates.findIndex((c) => (c.loc & (LOC_M | LOC_S)) !== 0
        && placeToYgoZone({ player: c.ctrl, loc: c.loc & LOC_M ? LOC_M : LOC_S, seq: c.seq }, prompt.player, me) === target.zone);
      if (index < 0) return false;
    } else {
      const matches = candidates
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => (c.loc & LOC_HAND) !== 0 && c.code === target.code && (c.ctrl === prompt.player ? me : 1 - me) === target.player);
      if (matches.length === 0) return false;
      // The copy the double-click's first click picked.
      index = (matches.find((m) => g?.key === m.i) ?? matches.find((m) => !selectedRef.current.includes(m.i)) ?? matches[0]).i;
    }
    // Its first click already answered a single pick / an unselect: nothing more to do.
    if (prompt.kind === "unselectCard" || (prompt.max ?? 1) <= 1) return true;
    doublePick(index, index);
    return true;
  };
  useEffect(() => {
    return duel.assistController.setPromptDoublePick((target) => doublePickRef.current(target));
  }, [duel]);
  // A card just dropped from the hand: its position question is answered by the drop (summon: face-up
  // Attack, Set: face-down Defense) when that position is offered.
  const dropPosition = dropPositionAnswer(prompt, duel.assistController.dropIntent, Date.now());
  useEffect(() => {
    if (dropPosition === null || busy) return;
    duel.assistController.clearDropIntent();
    respond(`position:${dropPosition}`, { position: dropPosition }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropPosition, busy]);

  const pickerPopup = pilePicker && pickerOpen && pickerContainer && (
    <PileChoicePopup
      duel={duel}
      prompt={prompt}
      container={pickerContainer}
      selected={selected}
      busy={busy}
      pendingKey={pendingKey}
      onToggle={(group) => { noteClick(group.key); select(toggleGroupSelection(prompt, selectedRef.current, group)); }}
      // Double-click / double-tap a card: picked, and confirmed when that completes the choice (as on the board).
      onDoublePick={quickActionEnabled(duel) ? (group) => doublePick(group, group.key) : undefined}
      onPick={(i) => respond(`pick:${i}`, { index: i })}
      onConfirm={() => respond("confirm", { indices: selected })}
      onCancel={prompt.cancelable ? () => respond("cancel", { indices: [] }) : undefined}
      onFinish={prompt.finishable || prompt.cancelable ? () => respond("finish", { index: -1 }) : undefined}
      onClose={() => setPickerOpen(false)}
      coachPick={coachPick}
    />
  );

  if (prompt.kind === "announceCard") {
    return (
      <div ref={probeRef} className="ygo-md-prompt-view">
        <NameCardPicker
          duel={duel} code={prompt.code} title={title} busy={busy} error={error} onGone={onGone}
          onConfirm={(code) => respond("name", { code })}
          cancelButton={heldCancel && <MdButton {...DECLINES} variant="secondary" disabled={busy} aria-keyshortcuts="Escape" onClick={cancelHeld}>{CANCEL_LABEL}</MdButton>}
        />
      </div>
    );
  }

  if (inDialog) {
    const imageOf = (code: number) => (code === 0 ? duel.cardBackUrl() : listImageUrl(duel, duel.ygo?.state?.getCardData(code)));
    // A card whose image fails (a token has none): the token image / tile, else the card back.
    const fallbacksOf = (code: number) => cardImageFallbacks(duel, code === 0 ? null : duel.ygo?.state?.getCardData(code));
    const subjectCode = prompt.code || prompt.purpose?.code || decodeDescription(prompt.description)?.code;
    const terms = [
      ...PROMPT_KEYWORDS,
      prompt.kind === "place" && duel.assistController.cardToPlace ? nameOf(duel.assistController.cardToPlace) : undefined,
      subjectCode ? nameOf(subjectCode) : undefined,
      ...candidates.map((c) => (c.code ? nameOf(c.code) : undefined)),
    ];
    const thumbGroups = (thumbs: Array<{ view: ThumbView; ref: CardRefData }>) =>
      groupByLocation(thumbs, (t) => t.ref, prompt.player).map((g) => ({ ...g, items: g.items.map((t) => t.view) }));
    const cancelButton = prompt.cancelable && (
      <MdButton {...DECLINES} variant="secondary" disabled={busy} busy={pendingKey === "cancel"} onClick={() => respond("cancel", { indices: [] })}>Cancel</MdButton>
    );
    let dialogBody: ReactNode = null;
    let footer: ReactNode = null;
    switch (prompt.kind) {
      case "card":
      case "tribute": {
        if (pilePicker) {
          footer = <MdButton variant="primary" onClick={() => setPickerOpen(true)}>{reopenLabel(pileTabs(prompt))}</MdButton>;
          break;
        }
        if (only !== null) {
          const c = candidates[only];
          const confirmOnly = () => respond("confirm", { indices: [only] });
          dialogBody = <CardThumbGroups disabled={busy} groups={thumbGroups([{
            ref: c,
            view: {
              key: `only:${only}`, code: c.code, name: cardName(c.code, c), imageUrl: imageOf(c.code), imageFallbacks: fallbacksOf(c.code), selected: true,
              badge: candidates.length > 1 ? `×${candidates.length}` : undefined, onClick: confirmOnly, onHover: hoverFor(c),
            },
          }])} />;
          footer = <>
            {cancelButton}
            <MdButton variant="primary" disabled={busy} busy={pendingKey === "confirm"} onClick={confirmOnly}>Confirm</MdButton>
          </>;
          break;
        }
        const valid = isSelectionValid(prompt, selected);
        const multi = (prompt.max ?? 1) > 1;
        const singlePick = !multi && (prompt.min ?? 1) <= 1;
        dialogBody = <CardThumbGroups disabled={busy} groups={thumbGroups(groupCandidates(candidates).map((group) => {
          const c = candidates[group.indices[0]];
          const copies = group.indices.length;
          const picked = group.indices.filter((i) => selected.includes(i)).length;
          return {
            ref: c,
            view: {
              key: group.key, code: c.code, name: cardName(c.code, c), imageUrl: imageOf(c.code), imageFallbacks: fallbacksOf(c.code), selected: picked > 0,
              badge: copies > 1 ? `×${copies}` : undefined,
              coachTag: pickTag(coachPick, group.indices),
              check: picked > 0 ? (multi && copies > 1 ? String(picked) : "✓") : undefined,
              onClick: () => { noteClick(group.key); select(toggleGroupSelection(prompt, selectedRef.current, group)); },
              // Single pick: picks and confirms; several: toggles once, confirming when that completes it.
              onDoubleClick: singlePick ? () => respond("confirm", { indices: [group.indices[0]] }) : multi ? () => doublePick(group, group.key) : undefined,
              onHover: hoverFor(c),
            },
          };
        }))} />;
        footer = <>
          {cancelButton}
          <MdButton variant="primary" disabled={busy || !valid} busy={pendingKey === "confirm"} onClick={() => respond("confirm", { indices: selected })}>
            {`Confirm${multi ? ` (${selected.length})` : ""}`}
          </MdButton>
        </>;
        break;
      }
      case "unselectCard":
        dialogBody = <CardThumbGroups disabled={busy} groups={thumbGroups(steadyOrder(candidates, prompt.player).map(({ card: c, index: i }) => ({
          ref: c,
          view: {
            key: `${c.ctrl}:${c.loc}:${c.seq}:${c.code}`, code: c.code, name: cardName(c.code, c), imageUrl: imageOf(c.code), imageFallbacks: fallbacksOf(c.code),
            coachTag: c.selected ? undefined : pickTag(coachPick, [i]),
            selected: !!c.selected, check: c.selected ? "✓" : undefined, busy: pendingKey === `pick:${i}`,
            onClick: () => respond(`pick:${i}`, { index: i }), onHover: hoverFor(c),
          },
        })))} />;
        if (prompt.finishable || prompt.cancelable) {
          footer = <MdButton {...(prompt.finishable ? {} : DECLINES)} variant={prompt.finishable ? "primary" : "secondary"} disabled={busy} busy={pendingKey === "finish"} onClick={() => respond("finish", { index: -1 })}>
            {prompt.finishable ? "Done" : "Cancel"}
          </MdButton>;
        }
        break;
      case "effectYesNo":
      case "yesNo": {
        const image = subjectCode ? imageOf(subjectCode) : undefined;
        dialogBody = image ? (
          <div className="ygo-md-prompt-subject">
            <img key={image} src={image} alt={nameOf(subjectCode as number) ?? ""} className="ygo-md-prompt-thumb-img" draggable={false} onError={(e) => applyImageFallback(e.currentTarget, fallbacksOf(subjectCode as number))} />
          </div>
        ) : null;
        footer = <>
          <MdButton {...DECLINES} variant="secondary" disabled={busy} busy={pendingKey === "no"} onClick={() => respond("no", { yes: 0 })}>No</MdButton>
          <MdButton variant="primary" disabled={busy} busy={pendingKey === "yes"} aria-keyshortcuts="Space" onClick={() => respond("yes", { yes: 1 })}>{YES_LABEL}</MdButton>
        </>;
        break;
      }
      case "option":
        dialogBody = <div className="ygo-md-prompt-options">
          {(prompt.options ?? []).map((desc, i) => (
            <MdButton key={`${i}:${desc}`} variant="secondary" className="ygo-md-prompt-option" disabled={busy} busy={pendingKey === `option:${i}`} onClick={() => respond(`option:${i}`, { option: i })}>
              {promptOptionLabel(prompt, desc, i, nameOf)}
            </MdButton>
          ))}
        </div>;
        break;
      case "position":
        dialogBody = <PositionFieldChoice
          duel={duel} prompt={prompt} busy={busy} pendingKey={pendingKey} respond={respond} inDialog
          fallback={<div className="ygo-md-prompt-options">
            {positionChoices(prompt.positions).map(({ position, label }) => (
              <MdButton key={position} variant="secondary" className="ygo-md-prompt-option" disabled={busy} busy={pendingKey === `position:${position}`} onClick={() => respond(`position:${position}`, { position })}>
                {label}
              </MdButton>
            ))}
          </div>}
        />;
        break;
      case "place":
        dialogBody = <div className="ygo-md-prompt-place"><PlaceChoice duel={duel} prompt={prompt} busy={busy} pendingKey={pendingKey} respond={respond} inDialog /></div>;
        break;
    }
    if (heldCancel) {
      footer = <>
        <MdButton {...DECLINES} variant="secondary" disabled={busy} aria-keyshortcuts="Escape" onClick={cancelHeld}>{CANCEL_LABEL}</MdButton>
        {footer}
      </>;
    }
    return (
      <div ref={probeRef} className="ygo-md-prompt-view">
        <PromptQuestion text={title} sub={subtitle} terms={terms} />
        {dialogBody}
        {footer && <MdFooter>{footer}</MdFooter>}
        {/* Marks the dialog hidden (CSS :has) while its pile view is open, so nothing covers it. */}
        {pilePicker && pickerOpen && <span data-board-chooser-open hidden />}
        {pickerPopup}
      </div>
    );
  }

  let body: ReactNode = null;
  switch (prompt.kind) {
    case "card":
    case "tribute": {
      // The pile view is the chooser (cards, picks, Confirm): the dialog keeps only its reopen button.
      if (only !== null) {
        const c = candidates[only];
        body = <div style={{ display: "flex", gap: 6 }}>
          <button
            className="ygo-card-item"
            type="button"
            disabled={busy}
            aria-busy={pendingKey === "confirm"}
            onClick={() => respond("confirm", { indices: [only] })}
            onMouseEnter={() => hoverFor(c)(true)}
            onMouseLeave={() => hoverFor(c)(false)}
            style={{ flexGrow: 1, fontWeight: 700, fontSize: 13, justifyContent: "center", boxShadow: `inset 0 0 0 1px ${HIGHLIGHT_CSS}` }}
          >
            {pendingKey === "confirm" ? <span className="ygo-inline-spinner" aria-hidden="true" /> : `Choose ${cardName(c.code, c)}${candidateWhere(c, prompt.player) ? ` · ${candidateWhere(c, prompt.player)}` : ""}`}
          </button>
          {prompt.cancelable && (
            <button className="ygo-card-item" type="button" disabled={busy} onClick={() => respond("cancel", { indices: [] })} style={{ fontSize: 13 }}>
              Cancel
            </button>
          )}
        </div>;
        break;
      }
      const valid = isSelectionValid(prompt, selected);
      body = <>
        {groupCandidates(candidates).map((group) => {
          const c = candidates[group.indices[0]];
          const copies = group.indices.length;
          const picked = group.indices.filter((i) => selected.includes(i)).length;
          const multi = (prompt.max ?? 1) > 1;
          return (
            <ChoiceButton
              key={group.key}
              label={`${cardName(c.code, c)}${copies > 1 ? ` ×${copies}` : ""}${multi && copies > 1 && picked ? ` (${picked} picked)` : ""}`}
              where={candidateWhere(c, prompt.player)}
              selected={picked > 0}
              highlight={onBoard(c)}
              disabled={busy}
              onClick={() => setSelected((prev) => toggleGroupSelection(prompt, prev, group))}
              onHover={hoverFor(c)}
            />
          );
        })}
        <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
          <button
            className="ygo-card-item"
            type="button"
            disabled={busy || !valid}
            aria-busy={pendingKey === "confirm"}
            onClick={() => respond("confirm", { indices: selected })}
            style={{ flexGrow: 1, fontWeight: 700, fontSize: 13, justifyContent: "center", ...(valid ? { boxShadow: `inset 0 0 0 1px ${HIGHLIGHT_CSS}` } : {}) }}
          >
            {pendingKey === "confirm" ? <span className="ygo-inline-spinner" aria-hidden="true" /> : `Confirm${(prompt.max ?? 1) > 1 ? ` (${selected.length})` : ""}`}
          </button>
          {prompt.cancelable && (
            <button className="ygo-card-item" type="button" disabled={busy} onClick={() => respond("cancel", { indices: [] })} style={{ fontSize: 13 }}>
              Cancel
            </button>
          )}
        </div>
      </>;
      break;
    }
    case "unselectCard":
      body = <>
        {steadyOrder(candidates, prompt.player).map(({ card: c, index: i }) => (
          <ChoiceButton
            key={`${c.ctrl}:${c.loc}:${c.seq}:${c.code}`}
            label={cardName(c.code, c)}
            where={candidateWhere(c, prompt.player)}
            selected={!!c.selected}
            highlight={onBoard(c)}
            disabled={busy}
            busy={pendingKey === `pick:${i}`}
            onClick={() => respond(`pick:${i}`, { index: i })}
            onHover={hoverFor(c)}
          />
        ))}
        {(prompt.finishable || prompt.cancelable) && (
          <ChoiceButton label={prompt.finishable ? "Done" : "Cancel"} disabled={busy} busy={pendingKey === "finish"} onClick={() => respond("finish", { index: -1 })} />
        )}
      </>;
      break;
    case "effectYesNo":
    case "yesNo":
      body = <div style={{ display: "flex", gap: 6 }}>
        <button className="ygo-card-item" type="button" disabled={busy} aria-busy={pendingKey === "yes"} aria-keyshortcuts="Space" onClick={() => respond("yes", { yes: 1 })}
          style={{ flexGrow: 1, fontWeight: 700, fontSize: 13, justifyContent: "center", boxShadow: `inset 0 0 0 1px ${HIGHLIGHT_CSS}` }}>
          {pendingKey === "yes" ? <span className="ygo-inline-spinner" aria-hidden="true" /> : YES_LABEL}
        </button>
        <button className="ygo-card-item" type="button" disabled={busy} aria-busy={pendingKey === "no"} onClick={() => respond("no", { yes: 0 })}
          style={{ flexGrow: 1, fontWeight: 700, fontSize: 13, justifyContent: "center" }}>
          {pendingKey === "no" ? <span className="ygo-inline-spinner" aria-hidden="true" /> : "No"}
        </button>
      </div>;
      break;
    case "option":
      body = <>
        {(prompt.options ?? []).map((desc, i) => (
          <ChoiceButton key={`${i}:${desc}`} label={promptOptionLabel(prompt, desc, i, nameOf)} disabled={busy} busy={pendingKey === `option:${i}`} onClick={() => respond(`option:${i}`, { option: i })} />
        ))}
      </>;
      break;
    case "position":
      // Picked on the field, next to the card; the buttons only when it can't be shown there.
      body = <PositionFieldChoice
        duel={duel} prompt={prompt} busy={busy} pendingKey={pendingKey} respond={respond} inDialog={inDialog}
        fallback={positionChoices(prompt.positions).map(({ position, label }) => (
          <ChoiceButton key={position} label={label} disabled={busy} busy={pendingKey === `position:${position}`} onClick={() => respond(`position:${position}`, { position })} />
        ))}
      />;
      break;
    case "place":
      body = <PlaceChoice duel={duel} prompt={prompt} busy={busy} pendingKey={pendingKey} respond={respond} />;
      break;
  }

  return (
    <div ref={probeRef} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.55, display: "flex", alignItems: "center", gap: 5, marginTop: 2 }}>
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: PICK_CSS, display: "inline-block" }} />
        Your choice
      </div>
      <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3 }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12, opacity: 0.7 }}>{subtitle}</div>}
      {pilePicker && (
        <button
          className="ygo-card-item"
          type="button"
          onClick={() => setPickerOpen(true)}
          style={{ fontWeight: 700, fontSize: 13, justifyContent: "center", boxShadow: `inset 0 0 0 1px ${HIGHLIGHT_CSS}` }}
        >
          {reopenLabel(pileTabs(prompt))}
        </button>
      )}
      {body}
      {heldCancel && <ChoiceButton label={CANCEL_LABEL} keys="Escape" disabled={busy} onClick={cancelHeld} />}
      {pickerPopup}
    </div>
  );
}
