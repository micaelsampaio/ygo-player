import { ChangeEvent, FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { YGOTextArea } from "../../../components/TextArea";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../../../core/YGODuel";
import { useCoach } from "../../coach-panel";
import { bindEscapeToCancel } from "../../../components/escape-to-cancel";
import { clickableProps } from "../../../components/a11y";

/** What a replay's chat panel reads off ygo-core: its command queue and position in it. */
type ReplayCommands = {
  index: number;
  at(index: number): { baseType?: string; data?: unknown } | undefined;
};

/**
 * The chat a replay has reached: its ChatCommands up to the current command
 * (ygo-core keeps index on the last command played, chat around it included).
 * ChatCommand only announces itself the first time it runs (when the replay
 * loads, before this panel listens), so a replay reads its chat off the log.
 */
export function replayChatMessages(commands: ReplayCommands): Array<{ username: string; message: string }> {
  const out: Array<{ username: string; message: string }> = [];
  for (let i = 0; i <= commands.index; i++) {
    const command = commands.at(i);
    if (command?.baseType !== "ChatCommand") continue;
    const data = (command.data ?? {}) as { username?: unknown; message?: unknown };
    if (typeof data.message !== "string") continue;
    out.push({ username: typeof data.username === "string" ? data.username : "", message: data.message });
  }
  return out;
}

/** Hard cap the server accepts for one chat message. */
export const CHAT_MAX_LENGTH = 100;

type ChatMessage = {
  key: string;
  username: string;
  owner: boolean;
  system?: boolean;
  /** A Duel Coach line: only this player sees it (never sent). */
  coach?: boolean;
  /** When it arrived: the coach's lines are merged in by time. */
  at?: number;
  message: ReactNode;
  /** The words alone, for the preview beside a phone's chat button. */
  text?: string;
};

/** What came in since the chat was last on screen. */
export interface ChatUnread {
  count: number;
  /** The newest of them: who and what. */
  last: { key: string; from: string; text: string } | null;
}

/** What re-sends the unread count to the parent: it must change with each new coach line too. */
export function chatUnreadKey(unread: { count: number; last?: { key?: string } | null }, coachUnread: number): string {
  return `${unread.count}:${unread.last?.key ?? ""}:${coachUnread}`;
}

export const NO_UNREAD: ChatUnread = { count: 0, last: null };

/** The messages by others after the first `seen` of them (your own never count as unread). */
export function unreadMessages(messages: ReadonlyArray<Pick<ChatMessage, "key" | "username" | "owner" | "system" | "text">>, seen: number): ChatUnread {
  const others = messages.filter((m) => !m.owner);
  const count = Math.max(0, others.length - seen);
  const last = others[others.length - 1];
  return count === 0 || !last ? NO_UNREAD : { count, last: { key: last.key, from: last.system ? "" : last.username, text: last.text ?? "" } };
}

/** The phone's chat: a sheet over the board, opened by a button (LeftMenuPanel). */
export interface ChatSheet {
  open: boolean;
  onClose: () => void;
  /** Thinking / Wait. */
  actions?: ReactNode;
}

const lines = (text: string) => text.split(/\n/g).map((line, index) => <div key={index}>{line}</div>);

/** The chat's messages and the coach's lines, by arrival time (messages without a time keep their place). */
export function mergeCoachLines<T extends { at?: number }>(chat: T[], coach: T[]): T[] {
  if (!coach.length) return chat;
  const out: T[] = [];
  let j = 0;
  for (const m of chat) {
    while (j < coach.length && m.at !== undefined && (coach[j].at ?? 0) <= m.at) out.push(coach[j++]);
    out.push(m);
  }
  while (j < coach.length) out.push(coach[j++]);
  return out;
}

/** The chat's height (px): dragged on its top edge, remembered in this browser. */
export const CHAT_HEIGHT_KEY = "ygo-chat-height";
export const CHAT_MIN_HEIGHT = 200;
export const CHAT_DEFAULT_HEIGHT = 300;
/** Room the card details above keep (px). */
const CARD_AREA_MIN = 220;

/** A chat height within reach: no smaller than CHAT_MIN_HEIGHT, leaving the card area its room. */
export function clampChatHeight(height: number, viewport: number): number {
  const max = Math.max(CHAT_MIN_HEIGHT, viewport - CARD_AREA_MIN);
  return Math.round(Math.min(max, Math.max(CHAT_MIN_HEIGHT, height)));
}

function storedChatHeight(): number {
  try {
    const n = Number(localStorage.getItem(CHAT_HEIGHT_KEY));
    return Number.isFinite(n) && n > 0 ? n : CHAT_DEFAULT_HEIGHT;
  } catch {
    return CHAT_DEFAULT_HEIGHT;
  }
}

export function Chat({ duel, sheet, onScreen = true, onUnread }: {
  duel: YGODuel;
  /** Phones: the chat is a sheet. Without it, the chat of the side panel. */
  sheet?: ChatSheet;
  /** The side panel is open (a collapsed one hides the chat too). */
  onScreen?: boolean;
  onUnread?: (unread: ChatUnread) => void;
}) {
  const [isChatHidden, setIsChatHidden] = useState(false);
  const [chatHeight, setChatHeightState] = useState(() => clampChatHeight(storedChatHeight(), typeof window === "undefined" ? 900 : window.innerHeight));
  const setChatHeight = (h: number) => {
    const next = clampChatHeight(h, window.innerHeight);
    setChatHeightState(next);
    try { localStorage.setItem(CHAT_HEIGHT_KEY, String(next)); } catch { /* not remembered */ }
  };
  // Drag the top edge: up makes the chat taller (the card area above gives way).
  const onResizeStart = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = chatHeight;
    const move = (ev: PointerEvent) => setChatHeightState(clampChatHeight(startH + (startY - ev.clientY), window.innerHeight));
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setChatHeight(startH + (startY - ev.clientY));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const coach = useCoach(duel);
  const visible = sheet ? sheet.open : onScreen && !isChatHidden;
  // Coach lines that arrived while the chat was hidden: a dot on its toggle.
  const [seenCoach, setSeenCoach] = useState(0);
  const coachCount = coach.messages.length;
  useEffect(() => { if (visible) setSeenCoach(coachCount); }, [visible, coachCount]);
  const unreadCoach = !visible && coachCount > seenCoach;
  const [message, setMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const shouldAutoScroll = useRef(true);
  const isReplay = duel.config.gameMode === "REPLAY";
  // Who watches reads along, and writes only where no hand is hidden (the server refuses it too:
  // a line from someone who watches could be a hint). Their lines come back marked.
  const watching = duel.client?.type !== YGOClientType.PLAYER;
  const mayWrite = !watching || duel.ygo.options.hiddenInfo === false;
  const ownName = watching ? `${duel.client?.username} (watching)` : duel.client.username;

  // Messages that came in while the chat was not on screen (a replay's chat is a record, never new).
  const others = chatMessages.filter((m) => !m.owner).length;
  const [seenMessages, setSeenMessages] = useState(0);
  useEffect(() => { if (visible) setSeenMessages(others); }, [visible, others]);
  const unread = isReplay || visible ? NO_UNREAD : unreadMessages(chatMessages, seenMessages);
  const unreadKey = chatUnreadKey(unread, unreadCoach ? coachCount - seenCoach : 0);
  useEffect(() => {
    onUnread?.(unread.count === 0 && unreadCoach ? { count: coachCount - seenCoach, last: null } : unread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadKey, onUnread]);

  const sheetOpen = !!sheet?.open;
  const closeSheet = sheet?.onClose;
  useEffect(() => (sheetOpen && closeSheet ? bindEscapeToCancel(document, closeSheet) : undefined), [sheetOpen, closeSheet]);
  // A sheet that opens starts at the newest message.
  useEffect(() => { if (sheetOpen) messagesEndRef.current?.scrollIntoView({ block: "nearest" }); }, [sheetOpen]);

  const toggleChat = () => {
    setIsChatHidden(prev => !prev);
  };

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setMessage(e.target.value.slice(0, CHAT_MAX_LENGTH));
  };

  const submitMessage = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    sendMessage();
  };

  const sendMessage = () => {
    if (message.trim().length > 0) {
      duel.serverActions.chat.send(message.trim());
      setMessage("");
    }
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [message, visible]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const distanceToBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      shouldAutoScroll.current = distanceToBottom < 80;
    };

    container.addEventListener("scroll", handleScroll);
    return () => container.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const toChatMessage = (data: { username: string; message: string }, key: string): ChatMessage => ({
      key,
      username: data.username,
      owner: data.username === ownName,
      at: Date.now(),
      message: lines(data.message),
      text: data.message,
    });

    if (isReplay) {
      // A replay: the chat up to where it stands, again on every step, seek or rewind.
      const sync = () => setChatMessages(replayChatMessages(duel.ygo.commands).map((m, i) => toChatMessage(m, `replay-${i}`)));
      sync();
      duel.ygo.events.on("command-redo", sync);
      duel.ygo.events.on("command-undo", sync);
      duel.events.on("commands-process-completed", sync);
      return () => {
        duel.ygo.events.off("command-redo", sync);
        duel.ygo.events.off("command-undo", sync);
        duel.events.off("commands-process-completed", sync);
      };
    }

    const handler = (data: { username: string; message: string }) => {
      setChatMessages((prev) => [...prev, toChatMessage(data, crypto.randomUUID())]);
    };
    const systemHandler = (data: { message: string }) => {
      const chatMessage: ChatMessage = {
        key: crypto.randomUUID(),
        username: "",
        owner: false,
        message: data.message,
        text: data.message,
        system: true,
        at: Date.now(),
      };
      setChatMessages((prev) => [...prev, chatMessage]);
    }

    duel.ygo.events.on("chat-message", handler);
    duel.events.on("system-chat-message", systemHandler);
    return () => {
      duel.ygo.events.off("chat-message", handler);
      duel.events.off("system-chat-message", systemHandler);
    };
  }, [duel, isReplay, ownName]);

  useEffect(() => {
    if (shouldAutoScroll.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, coachCount]);

  const shown = isReplay ? chatMessages : mergeCoachLines(chatMessages, coach.messages.map((m): ChatMessage => ({
    key: `coach:${m.key}`, username: "Coach", owner: false, coach: true, at: m.at, message: lines(m.text),
  })));

  let prevUser = "";

  if(duel.ygo.options.showChat === false) return null;

  const unreadWords = unread.count > 0 ? " (new messages)" : unreadCoach ? " (new coach tips)" : "";
  const folded = !sheet && isChatHidden;

  return (
    <div
      className={sheet
        ? `ygo-left-menu-chat-container ygo-chat-sheet${sheet.open ? "" : " ygo-chat-sheet-closed"}`
        : `ygo-left-menu-chat-container ${folded ? "ygo-hidden" : ""}`}
      style={sheet || folded ? undefined : ({ "--ygo-chat-height": `${chatHeight}px` } as React.CSSProperties)}
      {...(sheet ? { role: "dialog", "aria-label": "Chat" } : {})}
    >
      {sheet && (
        <div className="ygo-chat-sheet-header">
          <span className="ygo-chat-sheet-title">Chat</span>
          {sheet.actions}
          <div className="ygo-close ygo-chat-sheet-close" {...clickableProps(sheet.onClose, "Close")}></div>
        </div>
      )}
      {!sheet && !isChatHidden && (
        <div
          className="ygo-chat-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the chat"
          aria-valuemin={CHAT_MIN_HEIGHT}
          aria-valuenow={chatHeight}
          tabIndex={0}
          title="Drag to resize the chat · double-click to reset"
          onPointerDown={onResizeStart}
          onDoubleClick={() => setChatHeight(CHAT_DEFAULT_HEIGHT)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setChatHeight(chatHeight + 40); }
            else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); setChatHeight(chatHeight - 40); }
          }}
        />
      )}
      {!sheet && <div className="ygo-chat-toggle-wrapper">
        <button
          type="button"
          className="ygo-chat-toggle-btn"
          onClick={toggleChat}
          aria-label={isChatHidden ? `Show chat${unreadWords}` : "Hide chat"}
          aria-expanded={!isChatHidden}
          title={isChatHidden ? `Show chat${unreadWords}` : "Hide chat"}
        >
          <div className={`ygo-close-btn-icon ${isChatHidden ? "ygo-collapsed" : ""}`}></div>
          {(unreadCoach || unread.count > 0) && <span className="ygo-chat-coach-dot" aria-hidden="true" />}
        </button>
      </div>}
      <div className={`ygo-chat-container ${folded ? "ygo-hidden" : ""}`}>
        <div className="ygo-chat-messages" ref={messagesContainerRef}>
          {shown.length === 0 && <div className="ygo-chat-empty">{chatEmptyText({ isReplay, watching, botDuel: !!duel.ygo?.options?.botDuel, solo: !!(duel.ygo?.options as { solo?: unknown } | undefined)?.solo })}</div>}
          {shown.map((msg) => {

            if (msg.coach) {
              prevUser = "";
              return (
                <div key={msg.key} className="ygo-chat-message left ygo-chat-coach" aria-label="Coach (only you see this)">
                  <div className="ygo-text-xs ygo-chat-coach-name">Coach · only you</div>
                  {msg.message}
                </div>
              );
            }

            if (msg.system) {
              prevUser = "";
              return <div key={msg.key} className="ygo-schat-message">{msg.message}</div>
            }

            const className = msg.owner
              ? "ygo-chat-message right"
              : "ygo-chat-message left";
            const username = prevUser !== msg.username ? msg.username : "";
            prevUser = msg.username;
            return (
              <div key={msg.key} className={className}>
                {username && <div className="ygo-text-xs">{username}</div>}
                {msg.message}
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>

        {!isReplay && !mayWrite && <p className="ygo-chat-readonly">Only the players write here while hands are hidden.</p>}
        {!isReplay && mayWrite && <form className="ygo-chat-input" onSubmit={submitMessage}>
          <YGOTextArea
            className="ygo-single-line"
            ref={textareaRef}
            placeholder="Type a message…"
            aria-label="Chat message"
            maxLength={CHAT_MAX_LENGTH}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                sendMessage();
              }
            }}
            value={message}
            onChange={handleChange} />
          <div className="ygo-chat-input-footer">
            <span
              className={`ygo-chat-counter${message.length >= CHAT_MAX_LENGTH ? " ygo-chat-counter-full" : ""}`}
              aria-live="polite"
            >
              {message.length}/{CHAT_MAX_LENGTH}
            </span>
            <button
              type="submit"
              className="ygo-btn ygo-btn-primary ygo-btn-sm"
              disabled={message.trim().length === 0}
            >
              Send
            </button>
          </div>
        </form>}
      </div>
    </div>
  );
}

/** The empty chat's line: only a duel you play against a person invites a hello (not a replay, a duel you watch, a bot duel or solo practice). */
export function chatEmptyText({ isReplay, watching = false, botDuel, solo }: { isReplay: boolean; watching?: boolean; botDuel: boolean; solo: boolean }): string {
  return isReplay || watching || botDuel || solo ? "No messages yet." : "No messages yet. Say hi to your opponent.";
}
