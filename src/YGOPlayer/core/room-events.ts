/**
 * Room-scoped requests to ygo-socket-server that don't go through ygo-core's
 * command stream, and the events the server answers with. The player sends
 * them through its YGOClient (no acks), so every answer arrives as an event
 * with the room's id; YGOServerActions turns them into duel events.
 *
 * Server side: transport/handlers/puzzle.handler.ts (puzzle:*), room.handler.ts
 * (duel:preferences:set), transport/handlers/deckSearch.handler.ts (duel:deck:*) and
 * transport/handlers/zoneViewing.handler.ts (duel:viewing) and deciding.handler.ts (duel:deciding).
 */

/** Server event → the duel event (duel.events) it is dispatched as. */
export type YGORoomDuelEvent = "puzzle-state" | "duel-preferences" | "deck-search-contents" | "deck-search-taken" | "opponent-zone-viewing" | "opponent-deciding" | "activation-option";

export const ROOM_EVENTS: Readonly<Record<string, YGORoomDuelEvent>> = {
  "puzzle:state": "puzzle-state",
  "duel:preferences": "duel-preferences",
  "duel:deck:contents": "deck-search-contents",
  "duel:deck:taken": "deck-search-taken",
  // The other duelist's open pile viewer, zone name only (ui/components/player-hud/zone-viewing.ts).
  "duel:viewing": "opponent-zone-viewing",
  // The other duelist has an engine question open, or no longer: a boolean, and that it is about a card name (ui/local-deciding.ts).
  "duel:deciding": "opponent-deciding",
  // The option an activation chose, after its Activate was shown (domain/activation-option.ts, item 66).
  "duel:activation-option": "activation-option",
};

/**
 * The duel event for a server event, or null when it isn't one of these or
 * it's about another room.
 */
export function roomEventFor(eventName: string, data: unknown, roomId: unknown): YGORoomDuelEvent | null {
  const duelEvent = ROOM_EVENTS[eventName];
  if (!duelEvent) return null;
  const eventRoom = (data as { roomId?: unknown } | null)?.roomId;
  if (typeof roomId === "string" && typeof eventRoom === "string" && eventRoom !== roomId) return null;
  return duelEvent;
}

/** The room this duel is played in (rules.roomId, see ygo-socket-server buildGameRules). */
export function duelRoomId(options: unknown): string | null {
  const roomId = (options as { roomId?: unknown } | null | undefined)?.roomId;
  return typeof roomId === "string" && roomId ? roomId : null;
}
