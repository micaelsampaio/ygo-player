import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { LifePointsPopover } from "./LifePointsPopover";
import { installMiniDom } from "./mini-dom.test-helper";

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
  it("can be closed with a button, and opens without the keyboard over it", () => {
    expect(renderToStaticMarkup(editor)).toContain('aria-label="Close"');
    expect(openOn(true)).toBe("div");
  });

  it("with a mouse the number field has the focus at once, as before", () => {
    expect(openOn(false)).toBe("input");
  });
});
