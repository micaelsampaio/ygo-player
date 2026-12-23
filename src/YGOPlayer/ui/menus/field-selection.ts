import { useEffect, useRef } from "react";
import { YGOGameUtils, type FieldZone } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import type { ActionCardSelection } from "../../actions/ActionSelectCard";
import type { CardZone } from "../../game/CardZone";
import { getGameZone } from "../../scripts/ygo-utils";

export interface FieldSelectionItem<T> {
  /** The ygo zone ("M-2", "S2-1"…) to glow / click. */
  zone: string;
  /** What a click on that zone answers. */
  value: T;
}

export interface FieldSelectionOptions<T> {
  /** "zone": every listed zone; "card": only zones that hold a card. */
  selectionType: "zone" | "card";
  onPick: (value: T) => void;
}

/** How long after a menu closed the glow comes back: one menu opening from another is not a close
 * (YGOActionManager.setActionNextFrame clears first and opens a frame + 10 ms later). */
export const GLOW_BACK_MS = 80;

/**
 * Glows `items` on the field through ActionCardSelection and answers a click
 * with its value. The engine is waiting for the answer, so nothing the player
 * does beside the glow drops the question: a click away is ignored, and the
 * glow comes back once a menu that replaced it (a hand card's, a pile's) is
 * closed, and after animations, which briefly clear the field action
 * (disable- / enable-game-actions). Returns the cleanup: it takes the glow down when it
 * is still showing. Does nothing (returns a no-op) when the duel has no card
 * selection.
 */
export function startFieldSelection<T>(duel: YGODuel, items: FieldSelectionItem<T>[], opts: FieldSelectionOptions<T>): () => void {
  const selection = duel.gameController?.getComponent<ActionCardSelection>("action_card_selection");
  if (!selection) return () => {};
  let id = -1;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const manager = duel.actionManager;

  const start = () => {
    if (disposed || (id !== -1 && selection.isSelecting(id))) return;
    const byZone = new Map<CardZone, T>();
    for (const item of items) {
      // A zone id that names no field zone ("S-9") finds no CardZone and is skipped.
      const cardZone = getGameZone(duel, YGOGameUtils.getZoneData(item.zone as FieldZone));
      if (cardZone && (opts.selectionType === "zone" || cardZone.getCardReference())) byZone.set(cardZone, item.value);
    }
    if (byZone.size === 0) return;
    const again = id !== -1;
    id = selection.startSelection({
      zones: [...byZone.keys()],
      selectionType: opts.selectionType,
      onSelectionCompleted: (cardZone: CardZone) => {
        if (!byZone.has(cardZone) || disposed) return;
        opts.onPick(byZone.get(cardZone) as T);
      },
      held: true,
      again,
    });
  };

  start();
  const onEnable = () => { clearTimeout(timer); timer = setTimeout(start, 0); };
  duel.events.on("enable-game-actions", onEnable);
  // Something else had the board (a card menu, Settings, a pile) and closed.
  const offIdle = manager.onIdle?.(() => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (manager.isIdle()) start(); }, GLOW_BACK_MS);
  });
  return () => {
    disposed = true;
    clearTimeout(timer);
    duel.events.off("enable-game-actions", onEnable);
    offIdle?.();
    // Still showing (the prompt went away, or the panel is answering it): take it down.
    if (id !== -1 && selection.isSelecting(id)) duel.actionManager.clearAction();
  };
}

/**
 * startFieldSelection for as long as `enabled` and the items (by `itemsKey`,
 * their identity — items are rebuilt every render) stay the same.
 */
export function useFieldSelection<T>(
  duel: YGODuel,
  items: FieldSelectionItem<T>[],
  itemsKey: string,
  { selectionType, enabled, onPick }: {
    selectionType: "zone" | "card";
    enabled: boolean;
    onPick: (value: T) => void;
  },
) {
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    if (!enabled || items.length === 0) return;
    return startFieldSelection(duel, items, {
      selectionType,
      onPick: (value) => onPickRef.current(value),
    });
    // `items` is rebuilt every render; itemsKey is its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel, itemsKey, enabled]);
}
