import type { TurnHint } from "../turn-hint";
import "./turn-hint-banner.css";

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
/** Mouse clicks don't focus the banner's buttons: Space stays the panel's Next Phase / Don't respond. */
const keepFocusOff = (e: { preventDefault(): void }) => e.preventDefault();

/**
 * The "Your turn" hint: one line pinned above the hand, outside the Assisted panel (it shows
 * whether the panel is collapsed or not), with the move it names as its button.
 */
export function TurnHintBanner({ hint, busy, onAction, onDismiss, underDialog = false }: {
  hint: TurnHint;
  /** The chain dialog is up above it (phones: the banner sits at the bottom then). */
  underDialog?: boolean;
  busy: boolean;
  onAction: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={underDialog ? "ygo-turn-hint is-under-dialog" : "ygo-turn-hint"}
      role="status"
      aria-live="polite"
      data-testid="turn-hint-banner"
      data-kind={hint.kind}
      onClick={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onMouseMove={stop}
      onPointerDown={stop}
      onWheel={stop}
    >
      <span className="ygo-turn-hint-text">{hint.text}</span>
      <button
        type="button"
        className="ygo-turn-hint-action"
        disabled={busy}
        aria-busy={busy || undefined}
        onMouseDown={keepFocusOff}
        onClick={onAction}
      >
        {hint.actionLabel}
      </button>
      <button
        type="button"
        className="ygo-turn-hint-close"
        aria-label="Hide these hints for good"
        title="Hide these hints for good (Settings turns them on again)"
        onMouseDown={keepFocusOff}
        onClick={onDismiss}
      >
        ✕
      </button>
    </div>
  );
}
