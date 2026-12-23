import { useEffect, useState } from "react";
import type { ChatUnread } from "./chat";
import { stopPropagationCallback } from "../../../../scripts/utils";

/** How long the newest message shows beside the button. */
export const CHAT_PREVIEW_MS = 6000;

/** What the button is called: with how many messages wait, for those who cannot see the mark. */
export function chatButtonLabel(count: number): string {
  return count === 0 ? "Chat" : count === 1 ? "Chat, 1 new message" : `Chat, ${count} new messages`;
}

/**
 * The phone's way to the chat: a round button with the number of new messages, and the newest one
 * beside it for a moment. The preview takes no taps, the board under it stays playable.
 */
export function MobileChatButton({ unread, open, toggle }: { unread: ChatUnread; open: boolean; toggle: () => void }) {
  const { count, last } = unread;
  const lastKey = last?.key;
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!lastKey) { setPreview(null); return; }
    setPreview(lastKey);
    const timer = setTimeout(() => setPreview(null), CHAT_PREVIEW_MS);
    return () => clearTimeout(timer);
  }, [lastKey]);

  return (
    <div className="ygo-mobile-chat">
      <button
        type="button"
        className="ygo-floating-button"
        aria-label={chatButtonLabel(count)}
        aria-expanded={open}
        title="Chat"
        onClick={(e) => { stopPropagationCallback(e); toggle(); }}
      >
        <svg className="ygo-floating-button-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
        {count > 0 && <span className="ygo-chat-unread" aria-hidden="true">{count > 9 ? "9+" : count}</span>}
      </button>
      <div className="ygo-chat-preview-live" role="status" aria-live="polite">
        {last && preview === last.key && <div className="ygo-chat-preview">
          {last.from && <b>{last.from}: </b>}{last.text}
        </div>}
      </div>
    </div>
  );
}
