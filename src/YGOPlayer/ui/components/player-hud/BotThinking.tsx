import { BOT_THINKING_TEXT, type BotThinkingState } from "../../bot-thinking";

/**
 * The bot's "thinking" pill under its plate (ui/bot-thinking.ts says when).
 * The pill itself is hidden from screen readers; a polite live region says it
 * once per bot turn instead, so a long think isn't read out again and again.
 *
 * The same pill, with `label`, says which pile viewer the opponent has open
 * ("Opponent is looking at their Graveyard", zone-viewing.ts).
 */
export function BotThinking({ state, label }: { state: BotThinkingState; label?: string }) {
    const viewing = label !== undefined;
    return <>
        <div
            className={`ygo-bot-thinking${state.shown ? " ygo-bot-thinking-shown" : ""}${viewing ? " ygo-zone-viewing" : ""}`}
            aria-hidden="true"
            data-testid={viewing ? "zone-viewing" : "bot-thinking"}
        >
            {state.shown && <>
                <span className="ygo-bot-thinking-text">{label ?? BOT_THINKING_TEXT.replace(/…$/, "")}</span>
                {!viewing && <span className="ygo-bot-thinking-dots"><span /><span /><span /></span>}
            </>}
        </div>
        <div className="ygo-bot-thinking-live" role="status" aria-live="polite" aria-atomic="true">{state.announcement}</div>
    </>;
}
