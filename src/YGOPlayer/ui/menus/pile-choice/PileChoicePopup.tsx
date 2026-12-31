import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { YGODuel } from "../../../core/YGODuel";
import { stopPropagationCallback } from "../../../scripts/utils";
import { CandidateGroup, isSelectionValid, PromptData, promptTitle } from "../../assist-prompt";
import { createDoubleTapDetector, type DoubleTapDetector } from "../../../domain/double-tap";
import { pileChoiceClick, pileTabs } from "./pile-choice";
import { pickTag, type CoachPick } from "../../../domain/coach";
import "./style.css";
import { useDialogFocus } from "../../components/use-dialog-focus";
import { listImageUrl, onCardImageError } from "../../card-image-fallback";

/**
 * An engine card prompt answered in a pile view: the valid choices as a
 * card grid, one tab per pile.
 * Picking follows the prompt exactly as the panel's list does (it shares
 * its selection and responses); closing only minimizes it — the panel
 * keeps a button to bring it back.
 * A double-click (double-tap) on a card picks it and confirms when that completes the choice
 * (`onDoublePick`, given while the "Double-click for the quick action" setting is on).
 */
export function PileChoicePopup({ duel, prompt, container, selected, busy, pendingKey, onToggle, onDoublePick, onPick, onConfirm, onCancel, onFinish, onClose, coachPick = null }: {
  duel: YGODuel;
  /** The Duel Coach's pick for this choice (tags the card), or null. */
  coachPick?: CoachPick | null;
  prompt: PromptData;
  container: HTMLElement;
  /** "card" prompts: the candidate indices picked so far. */
  selected: number[];
  busy: boolean;
  pendingKey: string | null;
  onToggle: (group: CandidateGroup) => void;
  /** "card" prompts: the second click of a double-click on `group` (its first click toggled it). Absent: no double-click. */
  onDoublePick?: (group: CandidateGroup) => void;
  /** "unselectCard" prompts: each pick is sent at once. */
  onPick: (index: number) => void;
  onConfirm: () => void;
  onCancel?: () => void;
  onFinish?: () => void;
  onClose: () => void;
}) {
  const tabs = useMemo(() => pileTabs(prompt), [prompt]);
  const [tabKey, setTabKey] = useState(() => tabs[0]?.key);
  const tab = tabs.find((t) => t.key === tabKey) ?? tabs[0];
  const [search, setSearch] = useState("");
  const candidates = prompt.candidates ?? [];
  const me = duel.perspective.playerIndex;
  const nameOf = (code: number) => duel.ygo?.state?.getCardData(code)?.name;
  const dataOf = (code: number) => duel.ygo?.state?.getCardData(code);
  const isUnselect = prompt.kind === "unselectCard";
  const valid = !isUnselect && isSelectionValid(prompt, selected);
  const max = prompt.max ?? 1;
  const tapsRef = useRef<DoubleTapDetector | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef);
  tapsRef.current ??= createDoubleTapDetector();

  useEffect(() => {
    const unsubscribe = duel.globalHotKeysManager.on("escPressed", onClose);
    return () => unsubscribe();
  }, [duel, onClose]);

  if (!tab) return null;

  const matches = (code: number) => !search || (code !== 0 && (nameOf(code) ?? "").toLowerCase().includes(search.toLowerCase()));
  const owner = tab.mine ? me : 1 - me;

  const showInfo = (code: number) => {
    const card = code === 0 ? undefined : dataOf(code);
    if (card) duel.gameActions.setSelectedCard({ player: owner, card, zone: owner === 1 ? "GY2" : "GY" });
  };

  const pickedIn = (group: CandidateGroup) => isUnselect
    ? group.indices.filter((i) => candidates[i]?.selected).length
    : group.indices.filter((i) => selected.includes(i)).length;
  // Unselect prompts: a card already picked isn't the coach's next pick.
  const tagOf = (indices: number[]) => pickTag(coachPick, isUnselect ? indices.filter((i) => !candidates[i]?.selected) : indices);
  const totalPicked = isUnselect ? candidates.filter((c) => c.selected).length : selected.length;

  return createPortal(
    <div className="game-popup ygo-pile-choice" role="presentation" onMouseMove={stopPropagationCallback} onClick={stopPropagationCallback}>
      <div ref={dialogRef} tabIndex={-1} className="game-popup-dialog ygo-menu-view-main-deck ygo-pile-choice-dialog" role="dialog" aria-modal="true" aria-label={promptTitle(prompt, nameOf)}>
        <div className="game-popup-header">
          <div className="game-popup-header-title">{promptTitle(prompt, nameOf)}</div>
          <div>
            <button aria-label="Minimize (reopen from the panel)" title="Minimize — reopen from the panel" className="ygo-close" onClick={onClose}></button>
          </div>
        </div>

        {tabs.length > 1 && (
          <div className="ygo-pile-choice-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.key} role="tab" type="button" aria-selected={t.key === tab.key}
                className={`ygo-pile-choice-tab${t.key === tab.key ? " active" : ""}`} onClick={() => setTabKey(t.key)}>
                {t.label} <span className="ygo-pile-choice-tab-count">{t.choices.length}</span>
              </button>
            ))}
          </div>
        )}

        <div className="game-popup-content-no-scroll ygo-flex ygo-gap-2 ygo-items-center ygo-pt-0">
          <div className="ygo-menu-view-main-deck-search-container">
            <input className="ygo-menu-view-main-deck-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a card..." aria-label="Search the choices" />
          </div>
        </div>

        <div className="game-popup-content">
          <div className="ygo-menu-view-main-deck-cards ygo-pile-choice-cards">
            {tab.choices.filter((c) => matches(c.code)).map(({ group, code }) => {
              const picked = pickedIn(group);
              const copies = group.indices.length;
              // Code 0: a card hidden from the player (the opponent's face-down card): its back, unnamed.
              const name = code === 0 ? "Hidden card" : nameOf(code) ?? `#${code}`;
              const busyHere = pendingKey === `pick:${group.indices[0]}`;
              return (
                <button
                  key={group.key}
                  type="button"
                  className={`ygo-pile-choice-card${picked ? " picked" : ""}`}
                  aria-pressed={picked > 0}
                  aria-label={`${name}${copies > 1 ? `, ${copies} copies` : ""}${picked ? ", picked" : ""}`}
                  disabled={busy}
                  aria-busy={busyHere}
                  onMouseEnter={() => showInfo(code)}
                  onFocus={() => showInfo(code)}
                  onClick={(e) => {
                    if (isUnselect) { onPick(group.indices[0]); return; }
                    if (onDoublePick && pileChoiceClick(tapsRef.current, group.key, e.clientX, e.clientY, Date.now()) === "double") onDoublePick(group);
                    else onToggle(group);
                  }}
                >
                  <img src={code === 0 ? duel.cardBackUrl() : listImageUrl(duel, dataOf(code))} alt="" className="ygo-card" onError={onCardImageError(duel, code === 0 ? null : dataOf(code))} />
                  {copies > 1 && <span className="ygo-pile-choice-copies">×{copies}</span>}
                  {picked > 0 && <span className="ygo-pile-choice-check" aria-hidden="true">{max > 1 ? picked : "✓"}</span>}
                  {tagOf(group.indices) && <span className="ygo-coach-pick-tag">{tagOf(group.indices)}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ygo-pile-choice-footer">
          <span className="ygo-pile-choice-count" aria-live="polite">
            {isUnselect ? `${totalPicked} picked` : `${totalPicked} of ${max} picked`}
          </span>
          {!isUnselect && (
            <button type="button" className="ygo-pile-choice-confirm" disabled={busy || !valid} aria-busy={pendingKey === "confirm"} onClick={onConfirm}>
              {pendingKey === "confirm" ? <span className="ygo-inline-spinner" aria-hidden="true" /> : "Confirm"}
            </button>
          )}
          {isUnselect && onFinish && (
            <button type="button" className="ygo-pile-choice-confirm" disabled={busy} onClick={onFinish}>{prompt.finishable ? "Done" : "Cancel"}</button>
          )}
          {!isUnselect && onCancel && (
            <button type="button" className="ygo-pile-choice-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          )}
        </div>
      </div>
    </div>,
    container,
  );
}
