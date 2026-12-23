import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CardMultipleSelectionMenu } from "./card-multiple-selection-menu";

const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const render = (props: Partial<Parameters<typeof CardMultipleSelectionMenu>[0]>) => text(renderToStaticMarkup(
  <CardMultipleSelectionMenu confirmButtonPivot={{ x: 1, y: 1 }} onCompleted={vi.fn()} onCancel={vi.fn()} {...props} />,
));

describe("CardMultipleSelectionMenu", () => {
  beforeEach(() => { vi.stubGlobal("window", { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }) }); });
  afterEach(() => vi.unstubAllGlobals());

  it("materials: what to choose, how many are chosen, that a tap elsewhere cancels, Cancel and Confirm", () => {
    expect(render({ title: "Choose materials for Proxy Dragon (1 chosen)" }))
      .toBe("|Choose materials for Proxy Dragon (1 chosen)|Tap anywhere else to cancel|Cancel|Confirm|");
  });

  it("one zone: no Confirm; the engine's own question: nothing here", () => {
    expect(render({ title: "Choose a zone for Gemini Elf", showConfirm: false })).toBe("|Choose a zone for Gemini Elf|Tap anywhere else to cancel|Cancel|");
    expect(render({ showConfirm: false })).toBe("");
  });
});
