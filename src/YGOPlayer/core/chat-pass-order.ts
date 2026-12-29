import type { Command, YGOCore } from "ygo-core";

/**
 * An "ok" in the chat passes priority: the server keeps the chat line and then the pass, but sends the
 * pass first. Kept in that order here, the page's last move would have another id than the server's
 * after a redo past them, and the server ignores an undo or a redo asked from another move than its own.
 */
export function keepChatBeforeItsPass({ commands }: Pick<YGOCore, "commands">, chat: Command): void {
  if (chat.baseType !== "ChatCommand") return;
  // The core puts a chat line at the end of its list, also with undone moves ahead.
  const all = commands.toArray();
  const pass = all.at(-2);
  if (pass?.commandId !== chat.commandId + 1) return;
  commands.clear();
  [...all.slice(0, -2), chat, pass].forEach((command) => commands.enqueue(command));
}
