/**
 * Android sends a contextmenu for a finger held still, on whatever lies under it. In the duel a
 * right click is a move (target a card, cancel a play, the previous chain mode) and a hold is only
 * for reading, so a touch's contextmenu stops here, before any handler, and the browser's own menu
 * for a picture stays away. Text fields keep it (paste); text keeps the browser's selection.
 */
export function bindTouchContextMenu(doc: EventTarget): () => void {
  let lastPointer = "";
  const onPointerDown = (event: Event) => { lastPointer = (event as PointerEvent).pointerType ?? ""; };
  const onContextMenu = (event: Event) => {
    // Chrome's contextmenu is a pointer event with its type; elsewhere the last press tells.
    if (((event as PointerEvent).pointerType || lastPointer) !== "touch") return;
    const target = event.target as Partial<Element> | null;
    if (!target?.closest?.(".ygo-player-core")) return;
    event.stopPropagation();
    if (target.closest("canvas,img,button,[role=button]")) event.preventDefault();
  };
  doc.addEventListener("pointerdown", onPointerDown, { capture: true });
  doc.addEventListener("contextmenu", onContextMenu, { capture: true });
  return () => {
    doc.removeEventListener("pointerdown", onPointerDown, { capture: true });
    doc.removeEventListener("contextmenu", onContextMenu, { capture: true });
  };
}
