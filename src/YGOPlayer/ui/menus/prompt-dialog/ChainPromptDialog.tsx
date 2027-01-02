/**
 * The chain window as Master Duel asks it: 'The effect of "X" is activated.
 * Chain another card or effect?', the cards that can be chained as
 * thumbnails grouped by location, and Don't respond (the default: also Space or a right-click on
 * the board) / Effect Activation. Players new to bot duels get a 10 s countdown that then answers
 * Don't respond (auto-pass-countdown.ts). Tapping a card picks it (it glows) and shows its text;
 * only Effect Activation activates it (with a mouse, a double-click too). With a single card to
 * chain it starts picked: Effect Activation is one click.
 */
import { useEffect, useRef, useState } from "react";
import { escapeOwnedElsewhere } from "../../components/escape-to-cancel";
import type { YGODuel } from "../../../core/YGODuel";
import type { OptionRow } from "../../assist-sections";
import { isShareTag, SHARE_SOURCE } from "../../../domain/coach";
import { CardTexts, type ReadableCard } from "./CardTexts";
import { chainQuestion, groupByLocation, openWindowContext, PROMPT_KEYWORDS } from "./prompt-dialog";
import { CardThumbGroups, MdButton, MdFooter, MdPromptDialog, PromptQuestion, type ThumbView } from "./PromptDialog";
import { cardImageFallbacks, listImageUrl } from "../../card-image-fallback";
import { countdownAnnouncement, countdownText, useAutoPassCountdown, type CountdownMemory } from "./auto-pass-countdown";
import { countdownInteractionIgnored, useDetailThinking } from "../../detail-thinking";
import { isTouchPrimary } from "../../../scripts/touch";
import { effectDisplayText } from "../../../domain/activated-effect";

/** One window's identity for its countdown: the decision it is, its question and its cards (not the row objects, re-made each render). */
export function chainWindowKey(decisionId: number | undefined, title: string, rows: ReadonlyArray<{ key: string }>): string {
  return `${decisionId ?? ""}|${title}|${rows.map((r) => r.key).join(",")}`;
}

/** The pass button's label, in every chain dialog (it was Cancel). */
export const DONT_RESPOND_LABEL = "Don't respond";

/** The Duel Coach in the dialog: its tags per card, and a note on the card being answered. */
export interface ChainDialogCoach {
  tagsFor(row: OptionRow): string[];
  keyNote: string | null;
  /** The newest chain link is the opponent's: say so when there's nothing to quote. */
  answering: boolean;
}

export function ChainPromptDialog({ duel, title, subtitle, rows, chainLength, respondingTo, answering, openWindow, busy, pendingKey, choose, onHover, coach, isTrigger, autoPassSeconds, decisionId, countdownMemory }: {
  duel: YGODuel;
  title: string;
  subtitle?: string | null;
  /** An open window (nothing to respond to, the bot's turn paused for you): a question to activate, and Continue. */
  openWindow?: boolean;
  rows: OptionRow[];
  chainLength?: number;
  respondingTo?: string;
  /** The effect a card would answer, to read here (public: its activation is on the chain). `scale`: it is only placed as a Pendulum Scale. */
  answering?: (ReadableCard & { scale?: boolean }) | null;
  busy: boolean;
  pendingKey: string | null;
  choose: (row: OptionRow) => void;
  onHover: (row: OptionRow | null) => void;
  coach?: ChainDialogCoach;
  /** An optional trigger ("If …: You can"): shown apart, since triggers go on the chain first. */
  isTrigger?: (row: OptionRow) => boolean;
  /** Players new to bot duels: Don't respond is answered after this many seconds untouched. */
  autoPassSeconds?: number;
  /** The engine's decision this window is (the panel's count of new decisions): the countdown
   * belongs to it, so two identical windows in a row each get their own. */
  decisionId?: number;
  /** Keeps the countdown if the dialog is mounted again for the same window. */
  countdownMemory?: CountdownMemory | null;
}) {
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const cards = rows.filter((r) => r.commandType !== "Pass");
  const passRow = rows.find((r) => r.commandType === "Pass");
  const others = rows.filter((r) => r.commandType !== "Pass" && r.code === undefined);
  const picked = cards.find((r) => r.key === pickedKey) ?? (cards.length === 1 ? cards[0] : null);
  // An open window says what just happened, like a response's question does ('"Rahu Dracotail"
  // resolved. Activate a card?'); a phase change keeps its own ("End of Main Phase: activate a card?").
  // "Activate now" (nothing on the chain, no phase moment) is a question too, an open window's or not.
  const plainActivate = title === "Activate now";
  const context = plainActivate
    ? openWindowContext((duel.ygo?.duelLog?.logs ?? []) as ReadonlyArray<{ type?: string; id?: number; chainLink?: number }>, (id) => duel.ygo.state.getCardData(id)?.name)
    : null;
  const question = plainActivate
    ? (context ? `${context.text}. Activate a card?` : "Activate a card now?")
    : chainQuestion({ title, chainLength, respondingTo, scale: answering?.scale });

  // The text under the cards: what you'd answer first, then the card you tap.
  const [reading, setReading] = useState<"theirs" | "mine">("theirs");
  const pickedText = picked?.code !== undefined ? duel.ygo?.state?.getCardData(picked.code)?.desc : undefined;
  const mine: ReadableCard | null = picked && pickedText ? { name: picked.label, text: effectDisplayText(pickedText) } : null;

  const thumbs: ThumbView[] = cards.filter((r) => r.code !== undefined).map((row) => ({
    key: row.key,
    code: row.code as number,
    name: row.label,
    imageUrl: listImageUrl(duel, duel.ygo?.state?.getCardData(row.code as number)),
    imageFallbacks: cardImageFallbacks(duel, duel.ygo?.state?.getCardData(row.code as number)),
    selected: row.key === picked?.key,
    busy: pendingKey === row.key,
    badge: row.count > 1 ? `×${row.count}` : undefined,
    // Never the activation: a tap on the card that starts picked played it (DU-06).
    onClick: () => { setPickedKey(row.key); setReading("mine"); },
    onDoubleClick: isTouchPrimary() ? undefined : () => choose(row),
    onHover: (on) => onHover(on ? row : null),
  }));
  // A right-click on the board answers Cancel too (as it backs out of a held play).
  const cancelRef = useRef<(() => void) | null>(null);
  cancelRef.current = passRow && !busy ? () => choose(passRow) : null;
  const canvas = duel.core?.renderer?.domElement;
  useEffect(() => {
    if (!canvas) return;
    const onContextMenu = (event: Event) => {
      if (!cancelRef.current || escapeOwnedElsewhere(document, () => !!duel.globalHotKeysManager?.claimed("escPressed"))) return;
      event.preventDefault();
      cancelRef.current();
    };
    canvas.addEventListener("contextmenu", onContextMenu);
    return () => canvas.removeEventListener("contextmenu", onContextMenu);
  }, [canvas, duel]);
  const resetKey = chainWindowKey(decisionId, title, rows);
  // The thinking pause (item 59): an activation's card detail open holds the count; opening,
  // reading and closing it don't stop it for good, it goes on from there once it's closed.
  const thinking = useDetailThinking(duel.events as never);
  const thinkingRef = useRef(thinking);
  thinkingRef.current = thinking;
  const countdown = useAutoPassCountdown({
    seconds: passRow ? autoPassSeconds : null,
    resetKey,
    paused: busy || thinking,
    onDone: () => cancelRef.current?.(),
    memory: countdownMemory,
    ignoreInteraction: (event) => countdownInteractionIgnored(thinkingRef.current, event.target),
  });
  const counting = !!countdown && !countdown.stopped && !countdown.fired;
  const rowOf = new Map(cards.map((r) => [r.key, r]));
  const byLocation = (list: ThumbView[]) => groupByLocation(list, (t) => {
    const loc = rowOf.get(t.key)?.data.loc;
    return { loc: typeof loc === "number" ? loc : undefined };
  });
  const groups = byLocation(thumbs);
  // Triggers and Quick Effects together: shown apart. Triggers go on the chain first; once a
  // Quick Effect is chained, a trigger may not be offered again.
  const triggerThumbs = isTrigger ? thumbs.filter((t) => { const r = rowOf.get(t.key); return !!r && isTrigger(r); }) : [];
  const split = triggerThumbs.length > 0 && triggerThumbs.length < thumbs.length;
  const quickThumbs = split ? thumbs.filter((t) => !triggerThumbs.includes(t)) : [];

  return (
    <MdPromptDialog label={question} className="ygo-assist-chain-dialog" resetKey={resetKey}>
      <PromptQuestion text={question} sub={subtitle} terms={[respondingTo ? `"${respondingTo}"` : null, context ? `"${context.name}"` : null, ...PROMPT_KEYWORDS, ...cards.map((r) => r.label)]} />
      {split ? (
        <div className="ygo-md-chain-kinds">
          <section aria-label="Trigger effects">
            <div className="ygo-md-chain-kind-title">Trigger effects</div>
            <CardThumbGroups groups={byLocation(triggerThumbs)} disabled={busy} />
          </section>
          <section aria-label="Quick effects">
            <div className="ygo-md-chain-kind-title">Quick effects</div>
            <CardThumbGroups groups={byLocation(quickThumbs)} disabled={busy} />
          </section>
          <div className="ygo-md-chain-kind-note">Triggers go on the chain first: chain a Quick Effect now and the triggers may not be offered again.</div>
        </div>
      ) : groups.length > 0 && <CardThumbGroups groups={groups} disabled={busy} />}
      <CardTexts theirs={answering ?? null} mine={mine} reading={reading} onRead={setReading} />
      {coach && <CoachDialogTips coach={coach} rows={cards} respondingTo={respondingTo} />}
      {others.length > 0 && (
        <div className="ygo-md-prompt-options">
          {others.map((row) => (
            <MdButton key={row.key} variant="secondary" className="ygo-md-prompt-option" disabled={busy} busy={pendingKey === row.key} onClick={() => choose(row)}>
              {row.label}
            </MdButton>
          ))}
        </div>
      )}
      {countdown && autoPassSeconds && (
        <>
          {/* Stopped, it keeps its space: the press that stops it would else move the card away from under the finger. */}
          <div className="ygo-md-autopass" aria-hidden="true" style={counting ? undefined : { visibility: "hidden" }}>
            <span>{countdownText(countdown.remaining)}</span>
            <span className="ygo-md-autopass-bar" style={{ animationDuration: `${autoPassSeconds}s`, ...(thinking ? { animationPlayState: "paused" } : {}) }} />
          </div>
          <span className="ygo-visually-hidden" role="status" aria-live="polite">{countdownAnnouncement(countdown, autoPassSeconds)}</span>
        </>
      )}
      <MdFooter>
        {passRow && (
          <MdButton variant="primary" className="ygo-md-dont-respond" disabled={busy} busy={pendingKey === passRow.key} onClick={() => choose(passRow)} aria-keyshortcuts="Space" title={`${DONT_RESPOND_LABEL} (Space, or right-click the board)`}>
            {DONT_RESPOND_LABEL}{counting ? ` (${countdown.remaining})` : ""}
            <kbd className="ygo-md-prompt-kbd ygo-key-hint" aria-hidden="true" title="Press Space">Space</kbd>
          </MdButton>
        )}
        <MdButton variant="secondary" disabled={busy || !picked} busy={!!picked && pendingKey === picked.key} onClick={() => picked && choose(picked)}>
          Effect Activation
        </MdButton>
      </MdFooter>
    </MdPromptDialog>
  );
}

/** A coach line for one card: "Ash Blossom: stops their search: 1 card from their Deck to their hand". */
interface CoachTip { key: string; name: string; tags: string[] }

/**
 * The one coach sentence to read first, for a window with a countdown: the shortest that says what
 * a card does here (a consequence), else the note on the card being answered, else the replay
 * share. Null when there is nothing to say.
 */
export function coachHeadline(tips: readonly CoachTip[], keyNote: string | null): { name: string | null; text: string } | null {
  const shortest = (list: { name: string; text: string }[]) =>
    [...list].sort((a, b) => a.name.length + a.text.length - b.name.length - b.text.length)[0] ?? null;
  const useful = tips.flatMap((t) => t.tags.filter((tag) => !isShareTag(tag)).slice(0, 1).map((text) => ({ name: t.name, text })));
  if (useful.length) return shortest(useful);
  if (keyNote) return { name: null, text: keyNote };
  return shortest(tips.flatMap((t) => t.tags.slice(0, 1).map((text) => ({ name: t.name, text }))));
}

/**
 * The coach's read of each card you can chain here (replay stats, the engine's denial count): one
 * short sentence, the rest folded behind "More" (opening it is a tap, so it stops the countdown).
 */
export function CoachDialogTips({ coach, rows, respondingTo }: { coach: ChainDialogCoach; rows: OptionRow[]; respondingTo?: string }) {
  const [open, setOpen] = useState(false);
  const tips: CoachTip[] = rows.map((row) => ({ key: row.key, name: row.label, tags: coach.tagsFor(row) })).filter((t) => t.tags.length > 0);
  if (!tips.length && !coach.keyNote && !coach.answering) return null;
  const headline = coachHeadline(tips, coach.keyNote);
  const lines = tips.reduce((n, t) => n + t.tags.length, 0) + (coach.keyNote ? 1 : 0);
  const shares = tips.some(({ tags }) => tags.some(isShareTag));
  return (
    <div className="ygo-md-coach-tips" role="note" aria-label="Coach">
      <div className="ygo-md-coach-tips-title">Coach</div>
      {!open && headline && <div>{headline.name && <><strong>{headline.name}</strong>: </>}{headline.text}</div>}
      {open && (
        <>
          {coach.keyNote && <div>{coach.keyNote}</div>}
          {tips.map((t) => <div key={t.key}><strong>{t.name}</strong>: {t.tags.join(" · ")}</div>)}
          {shares && <div className="ygo-md-coach-tips-source">{SHARE_SOURCE}</div>}
        </>
      )}
      {(lines > 1 || shares) && (
        <button type="button" className="ygo-md-coach-tips-more" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}>
          {open ? "Less" : "More"}
        </button>
      )}
      {!headline && (
        <div className="ygo-md-coach-tips-empty">No replay stats{respondingTo ? ` for answering ${respondingTo}` : ""} yet.</div>
      )}
    </div>
  );
}
