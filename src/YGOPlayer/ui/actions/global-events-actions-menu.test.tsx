import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { findAll, installMiniDom, type MiniElement } from "../components/player-hud/mini-dom.test-helper";

vi.mock("../components/use-anchored-menu", () => ({ useAnchoredMenu: () => undefined, useMenuBoxRef: () => () => undefined }));

import { GlobalEventsActionsMenu } from "./global-events-actions-menu";

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); });

function mount({ solo }: { solo: boolean }) {
  const gameActions = { swapPlayerHand: vi.fn(), sendToGy: vi.fn() };
  const field = { hand: [{ id: 1 }], monsterZone: [null] };
  const duel = {
    serverActions: { getActivePlayer: () => 0 },
    fields: [{ settings: { controlCards: true } }, { settings: { controlCards: solo } }],
    // The server says so for every room.
    ygo: { options: { controlOpponentCards: true }, getField: () => field, state: { fields: [field] } },
    gameActions,
  };
  root = createRoot(dom.container as never);
  act(() => root.render(<GlobalEventsActionsMenu duel={duel as never} transform={{} as never} />));
  /** Presses the button with this text, as React would. */
  const press = (label: string) => {
    const button = findAll(dom.container as never, (el: MiniElement) => el.textContent.trim() === label && Object.keys(el).some((k) => k.startsWith("__reactProps") && (el as any)[k].onClick)).pop();
    if (!button) throw new Error(`no button "${label}"`);
    const props = (button as any)[Object.keys(button).find((k) => k.startsWith("__reactProps"))!];
    act(() => props.onClick({ stopPropagation() {} }));
  };
  return { gameActions, press };
}

describe("GlobalEventsActionsMenu: a new hand or a random discard", () => {
  it("against someone asks first, and Cancel does nothing", () => {
    const { gameActions, press } = mount({ solo: false });
    press("New Random Hand");
    expect(gameActions.swapPlayerHand).not.toHaveBeenCalled();
    press("New hand");
    expect(gameActions.swapPlayerHand).toHaveBeenCalledWith({ player: 0 });
    press("Random Handrip");
    expect(gameActions.sendToGy).not.toHaveBeenCalled();
    press("Cancel");
    expect(gameActions.sendToGy).not.toHaveBeenCalled();
    press("Random Handrip");
    press("Send it");
    expect(gameActions.sendToGy).toHaveBeenCalledTimes(1);
  });

  it("in solo play (both hands are yours) it happens at once", () => {
    const { gameActions, press } = mount({ solo: true });
    press("New Random Hand");
    press("Random Handrip");
    expect(gameActions.swapPlayerHand).toHaveBeenCalledTimes(1);
    expect(gameActions.sendToGy).toHaveBeenCalledTimes(1);
  });
});
