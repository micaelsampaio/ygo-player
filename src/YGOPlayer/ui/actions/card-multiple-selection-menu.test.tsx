import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CardMultipleSelectionMenu } from "./card-multiple-selection-menu";

beforeEach(() => { vi.stubGlobal("window", { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }) }); });
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["several cards: a way to finish and a way out", { title: "Materials" }, ["Materials", "(hint)", "Cancel", "Confirm"]],
  ["one zone: a way out", { title: "Zone", showConfirm: false }, ["Zone", "(hint)", "Cancel"]],
  ["the engine's own question has its own box: nothing here", { showConfirm: false, onCancel: undefined }, []],
])("picking on the board, %s", (_name, props, shown) => {
  const html = renderToStaticMarkup(<CardMultipleSelectionMenu onCompleted={vi.fn()} onCancel={vi.fn()} {...props} />);
  expect(html.replace(/(-hint">)[^<]*/, "$1(hint)").split(/<[^>]+>/).filter(Boolean)).toEqual(shown);
});
