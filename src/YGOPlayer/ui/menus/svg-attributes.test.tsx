/* eslint-disable @typescript-eslint/no-explicit-any -- a hand-rolled duel stub */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { YGOClientType } from "ygo-core";
import { EventBus } from "../../scripts/event-bus";
import { installMiniDom } from "../components/player-hud/mini-dom.test-helper";
import { LeftMenuPanel } from "./menu-panel/LeftMenuPanel";
import { BottomRightActions } from "./bottom-right-actions";

vi.mock("./menu-panel/components/selected-card-menu", () => ({ SelectedCardMenu: () => null }));
vi.mock("./undo-buttons", () => ({
  RedoButton: () => null,
  UndoButton: () => null,
  useUndo: () => ({ canUndo: false, canRedo: false }),
}));
vi.mock("./chain-stops-button", () => ({ ChainStopsButton: () => null }));

/** SVG attributes must be the React camelCase names: React logs a console error for the hyphenated ones. */
const BAD_SVG_PROP = /Invalid DOM property|Unknown prop/;

function fakeDuel() {
  return {
    client: { type: YGOClientType.PLAYER, username: "Ana" }, config: { gameMode: "DUEL" }, continuousAccept: false,
    events: new EventBus<any>(), clearActions: vi.fn(),
    serverActions: { chat: { send: vi.fn() }, ygo: {} },
    ygo: { options: {}, events: new EventBus<any>(), commands: { index: -1, at: () => undefined } },
  };
}

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
let errors: unknown[][];
beforeEach(() => {
  dom = installMiniDom();
  vi.stubGlobal("HTMLInputElement", class {});
  (Object.getPrototypeOf(dom.container) as any).scrollIntoView = () => {};
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { errors.push(args); });
});
afterEach(() => { act(() => root?.unmount()); dom.restore(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const svgPropErrors = () => errors.filter((args) => args.some((a) => typeof a === "string" && BAD_SVG_PROP.test(a)));

describe("SVG attributes in the duel menus", () => {
  it("the left menu's settings (gear) icon uses camelCase stroke attributes", () => {
    const duel = fakeDuel();
    root = createRoot(dom.container as never);
    act(() => root.render(<LeftMenuPanel duel={duel as never} isMobileLayout={false} />));
    expect(svgPropErrors()).toEqual([]);
  });

  it("the bottom-right round buttons use camelCase stroke attributes", () => {
    const duel = fakeDuel();
    root = createRoot(dom.container as never);
    act(() => root.render(<BottomRightActions duel={duel as never} isMobileLayout={false} menuOpen={false} setMenuOpen={() => {}} />));
    expect(svgPropErrors()).toEqual([]);
  });
});
