import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AUTO_TELL_TEXT, ChainStopsControl } from "./chain-stops-control";

describe("ChainStopsControl: Auto's tell (item 58b)", () => {
  const render = (value: "auto" | "always" | "bluff" | "off", held = false) =>
    renderToStaticMarkup(<ChainStopsControl value={value} held={held} onChange={() => undefined} />);

  it("says under Auto that the opponent can tell, and how to hide it", () => {
    expect(AUTO_TELL_TEXT).toBe("Auto: your opponent can tell when you have a response. Use Bluff or Off to hide it.");
    expect(render("auto")).toContain(AUTO_TELL_TEXT);
  });

  it("not under Bluff, Off, Always, nor while OK is held", () => {
    for (const v of ["bluff", "off", "always"] as const) expect(render(v)).not.toContain("chain-stops-auto-tell");
    expect(render("auto", true)).not.toContain("chain-stops-auto-tell");
  });
});
