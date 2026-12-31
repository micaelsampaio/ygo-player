/**
 * "Declare a card name" (Prohibition, Mind Crush): the card that asks, a search field, and the names
 * the server says fit as cards. A tap selects one, Confirm sends it. Before anything is typed it
 * offers the player's own and the open cards.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { YGODuel } from "../../../core/YGODuel";
import { CARD_NAME_TEXT_MAX, moveInGrid, type CardName } from "../../../domain/card-names";
import { cardTileUrl } from "../../../domain/card-tile";
import { isTouchPrimary } from "../../../scripts/touch";
import { applyImageFallback, onCardImageError } from "../../card-image-fallback";
import { MdButton, MdFooter, PromptQuestion } from "../prompt-dialog/PromptDialog";
import { NAMES_IDLE_MS, namesStatusText, useCardNames } from "./use-card-names";
import "./style.css";

export function NameCardPicker({ duel, code, title, busy, error, onConfirm, onGone, cancelButton }: {
  duel: YGODuel;
  /** The card that asks for the name. */
  code?: number;
  title: string;
  busy: boolean;
  /** Why the last name did not count. */
  error?: string | null;
  onConfirm: (code: number) => void;
  /** The server says it has no such question any more: time to ask the engine again. */
  onGone: () => void;
  cancelButton?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  const text = typed.trim();
  const names = useCardNames(duel.assist?.names?.bind(duel.assist), text, onGone);
  const cards = names.list?.names ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  // Only a card that can be seen is sent: a new list without the selected one drops it.
  const selected = cards.find((c) => c.id === picked) ?? null;
  const fieldRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /** The selection was made with the keyboard: Confirm takes the focus once it can be pressed. */
  const toConfirm = useRef(false);

  // Ready to type, at first and after a refused name. Not on a touch screen (its keyboard would cover the
  // cards), never away from the chat.
  const focusField = () => {
    const writing = /^(INPUT|TEXTAREA|SELECT)$/i.test(document.activeElement?.tagName ?? "");
    if (!isTouchPrimary() && !writing) fieldRef.current?.focus({ preventScroll: true });
  };
  useEffect(focusField, []);
  useEffect(() => { if (error) focusField(); }, [error]);
  useEffect(() => { if (names.list && !selected) setPicked(null); }, [names.list, selected]);
  useEffect(() => {
    if (toConfirm.current && selected) confirmRef.current?.focus({ preventScroll: true });
    toConfirm.current = false;
  }, [selected]);
  // A question can end without a word to this page (the engine stopped): asked now and then, so the window closes with it.
  const askEngine = useRef(onGone);
  askEngine.current = onGone;
  useEffect(() => {
    if (busy) return undefined;
    const timer = setInterval(() => askEngine.current(), NAMES_IDLE_MS);
    return () => clearInterval(timer);
  }, [busy, text, picked]);
  // Escape empties the field first; only then it cancels the play (cancel-held-play.ts steps aside for this).
  useEffect(() => (typed ? duel.globalHotKeysManager.on("escPressed", () => setTyped("")) : undefined), [duel, typed]);

  const pick = (card: CardName, byKeyboard: boolean) => {
    setPicked(card.id);
    if (byKeyboard && card === selected) confirmRef.current?.focus({ preventScroll: true });
    else if (byKeyboard) toConfirm.current = true;
    // A phone's keyboard closes, so the cards and Confirm show.
    else if (isTouchPrimary()) fieldRef.current?.blur();
  };
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && typed) { e.stopPropagation(); setTyped(""); return; }
    if (e.key === "ArrowDown" && cards.length) { e.preventDefault(); cardRefs.current[0]?.focus(); }
    // The best match, once the list is the one for this text.
    if (e.key === "Enter" && !e.repeat && cards.length && names.list?.text === text) { e.preventDefault(); pick(cards[0], true); }
  };
  const onCardKey = (e: KeyboardEvent, index: number) => {
    const top = cardRefs.current[0]?.offsetTop;
    const columns = Math.max(1, cards.filter((_, i) => cardRefs.current[i]?.offsetTop === top).length);
    const next = moveInGrid(e.key, index, cards.length, columns);
    if (next === null) return;
    e.preventDefault();
    (next < 0 ? fieldRef.current : cardRefs.current[next])?.focus();
  };

  const asking = code ? duel.ygo?.state?.getCardData(code) : undefined;
  const tabStop = Math.max(0, cards.findIndex((c) => c.id === selected?.id));
  return (
    <>
      <div className="ygo-md-name-head">
        {asking?.images?.small_url && <img src={asking.images.small_url} alt="" className="ygo-md-prompt-thumb-img" draggable={false} onError={onCardImageError(duel, asking)} />}
        <PromptQuestion text={title} sub={asking?.name} terms={["card name"]} />
      </div>
      <input
        ref={fieldRef}
        type="search"
        enterKeyHint="search"
        className="ygo-input ygo-md-name-field"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={onFieldKey}
        maxLength={CARD_NAME_TEXT_MAX}
        placeholder="Search a card name..."
        aria-label="Search a card name"
        autoComplete="off"
        spellCheck={false}
      />
      {error && <div className="ygo-md-name-error" role="alert">{error}</div>}
      <div className="ygo-md-name-status" role="status">{namesStatusText(names, text)}</div>
      <div className="ygo-md-name-cards" role="group" aria-label="Cards" aria-busy={names.list?.text !== text}>
        {cards.map((card, i) => (
          <button
            key={card.id}
            ref={(el) => { cardRefs.current[i] = el; }}
            type="button"
            className={`ygo-md-prompt-thumb ygo-md-name-card${card === selected ? " is-selected" : ""}`}
            aria-pressed={card === selected}
            tabIndex={i === tabStop ? 0 : -1}
            title={card.name}
            // detail 0: Enter or Space, not a pointer.
            onClick={(e) => pick(card, e.detail === 0)}
            onKeyDown={(e) => onCardKey(e, i)}
          >
            <img
              src={duel.createCdnUrl(`/images/cards_small/${card.id}.jpg`)}
              alt=""
              loading="lazy"
              className="ygo-md-prompt-thumb-img"
              draggable={false}
              onError={(e) => applyImageFallback(e.currentTarget, [duel.createCdnUrl(`/images/cards/${card.id}.jpg`), cardTileUrl(card)])}
            />
            <span className="ygo-md-name-card-name">{card.name}</span>
            {card === selected && <span className="ygo-md-prompt-thumb-check" aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
      <MdFooter>
        {cancelButton}
        <MdButton
          ref={confirmRef}
          variant="primary"
          disabled={busy || !selected}
          aria-label={selected ? `Confirm ${selected.name}` : undefined}
          // The Enter that selected the card, still held down, must not send it too.
          onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}
          onClick={() => { if (selected) onConfirm(selected.id); }}
        >
          Confirm
        </MdButton>
      </MdFooter>
    </>
  );
}
