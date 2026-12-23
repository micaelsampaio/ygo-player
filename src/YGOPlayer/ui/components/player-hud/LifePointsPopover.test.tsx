import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { LifePointsPopover } from "./LifePointsPopover";
import { installMiniDom } from "./mini-dom.test-helper";

const css = readFileSync(new URL("./style.css", import.meta.url), "utf8");
const editor = <LifePointsPopover playerName="Ana" currentLp={8000} onApply={vi.fn()} onClose={vi.fn()} />;

let dom: ReturnType<typeof installMiniDom>;
let root: Root;
beforeEach(() => { dom = installMiniDom(); });
afterEach(() => { act(() => root?.unmount()); dom.restore(); });
const openOn = (coarse: boolean) => {
  (window as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia = () => ({ matches: coarse });
  root = createRoot(dom.container as never);
  act(() => root.render(editor));
  return (document.activeElement as unknown as { tagName: string }).tagName;
};

describe("LifePointsPopover on a phone (DU-25)", () => {
  it("is a sheet on the bottom edge with buttons at least 44 px high and 16 px text", () => {
    const sheet = css.slice(css.indexOf("buttons for a thumb (DU-25)"));
    expect(sheet).toMatch(/\.ygo-player-0 \.ygo-lp-popover,\s*\.ygo-player-core \.ygo-player-hud\.ygo-player-1 \.ygo-lp-popover \{[^}]*position: fixed;[^}]*bottom: 0;/);
    expect(sheet).toMatch(/\.ygo-lp-popover \.ygo-btn,\s*\.ygo-player-core \.ygo-lp-popover \.ygo-input \{[^}]*min-height: 44px;[^}]*font-size: 16px;/);
  });

  it("can be closed with a button, and opens without the keyboard over it", () => {
    expect(renderToStaticMarkup(editor)).toContain('aria-label="Close"');
    expect(openOn(true)).toBe("div");
  });

  it("with a mouse the number field has the focus at once, as before", () => {
    expect(openOn(false)).toBe("input");
  });
});
