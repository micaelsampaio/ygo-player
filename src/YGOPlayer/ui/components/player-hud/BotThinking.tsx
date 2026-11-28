import { BOT_THINKING_TEXT, type BotThinkingState } from "../../bot-thinking";

/**
 * The bot's "thinking" pill under its plate (ui/bot-thinking.ts says when).
 * The pill itself is hidden from screen readers; a polite live region says it
 * once per bot turn instead, so a long think isn't read out again and again.
 */
export function BotThinking({ state }: { state: BotThinkingState }) {
    return <>
        <div
            className={`ygo-bot-thinking${state.shown ? " ygo-bot-thinking-shown" : ""}`}
            aria-hidden="true"
            data-testid="bot-thinking"
        >
            {state.shown && <>
                <span className="ygo-bot-thinking-text">{BOT_THINKING_TEXT.replace(/…$/, "")}</span>
                <span className="ygo-bot-thinking-dots"><span /><span /><span /></span>
            </>}
        </div>
        <div className="ygo-bot-thinking-live" role="status" aria-live="polite" aria-atomic="true">{state.announcement}</div>
    </>;
}
