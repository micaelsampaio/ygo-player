import { BOT_THINKING_TEXT, type BotThinkingState } from "../../bot-thinking";

/**
 * The status pill on a plate's name line: one look (pill + three animated dots) for every
 * "someone is choosing" state. The bot's "Bot is thinking…" (ui/bot-thinking.ts says when), our
 * own "Thinking…" while an engine prompt waits on us, and "Opponent is thinking…" in a duel
 * against a person (ui/local-deciding.ts). Only the words change (`text`, with its ellipsis: the
 * dots draw it). The plate's CSS mirrors its place: left of the opponent's name, right of ours.
 * The pill itself is hidden from screen readers; a polite live region says it once instead, so
 * a long think isn't read out again and again.
 *
 * The same pill, with `label` (no dots), says which pile viewer the opponent has open
 * ("Opponent is looking at their Graveyard", zone-viewing.ts).
 */
export function StatusPill({ state, text = BOT_THINKING_TEXT, label, testId }: {
    state: BotThinkingState;
    text?: string;
    label?: string;
    testId?: string;
}) {
    const viewing = label !== undefined;
    return <>
        <div
            className={`ygo-bot-thinking${state.shown ? " ygo-bot-thinking-shown" : ""}${viewing ? " ygo-zone-viewing" : ""}`}
            aria-hidden="true"
            data-testid={testId ?? (viewing ? "zone-viewing" : "bot-thinking")}
        >
            {state.shown && <>
                <span className="ygo-bot-thinking-text">{label ?? text.replace(/…$/, "")}</span>
                {!viewing && <span className="ygo-bot-thinking-dots"><span /><span /><span /></span>}
            </>}
        </div>
        <div className="ygo-bot-thinking-live" role="status" aria-live="polite" aria-atomic="true">{state.announcement}</div>
    </>;
}

/** The bot's pill (and, with `label`, the zone-viewing one): the StatusPill with its default text. */
export const BotThinking = StatusPill;
