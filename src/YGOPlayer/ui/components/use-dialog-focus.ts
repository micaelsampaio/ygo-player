import { useLayoutEffect, type RefObject } from "react";

const isWriting = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
};

/**
 * A window that opens over the board takes the focus, so the keyboard and a screen reader are in it
 * and not on the board behind; closed, the focus goes back. The window itself (tabIndex -1), not its
 * search field: that would open a phone's keyboard over the cards. Never away from a message being written.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open = true) {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog || isWriting()) return;
    const before = document.activeElement as HTMLElement | null;
    dialog.focus({ preventScroll: true });
    return () => {
      if (before && before !== document.body && before.isConnected && (dialog.contains(document.activeElement) || document.activeElement === document.body)) before.focus({ preventScroll: true });
    };
  }, [ref, open]);
}
