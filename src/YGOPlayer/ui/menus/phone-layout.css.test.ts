import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = (file: string) => readFileSync(join(__dirname, file), "utf8");
const hint = css("turn-hint-banner.css");
const buttons = css("../../style/floating-buttons/floating-buttons.css");
const prompt = css("prompt-dialog/style.css");
const LANDSCAPE = "@media (max-height: 500px) and (orientation: landscape) and (pointer: coarse)";

/** The block of a media query: from its opening brace to the matching one. */
function block(source: string, query: string): string {
  const start = source.indexOf(query);
  expect(start, `${query} is in the file`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error("unbalanced braces");
}

describe("the duel on a phone (CSS contract; a browser check is the e2e's job)", () => {
  it("the turn hint's buttons are finger-sized on a phone", () => {
    const phone = block(hint, "@media (max-width: 767px)");
    expect(phone).toMatch(/ygo-turn-hint-action \{[^}]*min-height: 44px/);
    expect(phone).toMatch(/ygo-turn-hint-close \{[^}]*min-width: 44px;[^}]*min-height: 44px/);
  });

  it("a phone held sideways puts the hint in the free column left of the board, not over it", () => {
    const sideways = block(hint, LANDSCAPE);
    expect(sideways).toMatch(/left: calc\(env\(safe-area-inset-left, 0px\) \+ \d+px\)/);
    expect(sideways).toContain("bottom: auto");
    expect(sideways).not.toMatch(/bottom: \d+vh/);
    expect(sideways).toMatch(/width: clamp\([^;]*safe-area-inset-left/);
  });

  it("on a small phone held sideways the hint keeps its words for screen readers and shows only its buttons", () => {
    const small = block(hint, "@media (max-height: 500px) and (max-width: 740px) and (orientation: landscape) and (pointer: coarse)");
    expect(small).toMatch(/ygo-turn-hint-text \{[^}]*clip-path: inset\(50%\)/);
    expect(small).toMatch(/ygo-turn-hint \{[^}]*width: 84px;[^}]*flex-direction: column/);
  });

  it("the sideways menu sheet has two columns, so its rows fit under 500 px", () => {
    const sideways = block(buttons, LANDSCAPE);
    expect(sideways).toContain("grid-template-columns: 1fr 1fr");
    expect(sideways).toMatch(/ygo-menu-sheet-header \{[^}]*grid-column: 1 \/ -1/);
  });

  it("the round buttons are 40 px but answer touches over 44 px, without growing", () => {
    const phone = block(buttons, "/* MOBILE */\n    @media (max-width: 767px)");
    expect(phone).toMatch(/ygo-floating-button \{[^}]*width: 40px;[^}]*height: 40px/);
    expect(phone).toMatch(/ygo-floating-button::after \{[^}]*position: absolute;[^}]*inset: -3px/);
  });

  it("a question's answers stay in view: only what is above them scrolls", () => {
    const phone = block(prompt, "@media (max-width: 640px), (pointer: coarse) {\n  .ygo-player-core .ygo-md-prompt-button {");
    expect(phone).toMatch(/ygo-md-prompt-footer \{[^}]*position: sticky;[^}]*bottom: 0;/);
    expect(phone).toMatch(/ygo-md-prompt-button-label,[^}]*white-space: normal;/);
    // A card or option reached with the keyboard stops above them.
    expect(phone).toMatch(/:has\(\.ygo-md-prompt-footer\) \{[^}]*scroll-padding-bottom: 100px;/);
  });

  it("a phone held sideways gives a question the height there is", () => {
    const sideways = block(prompt, LANDSCAPE);
    expect(sideways).toMatch(/bottom: calc\(6px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*max-height: calc\(100% - 50px - env\(safe-area-inset-bottom, 0px\)\)/);
  });

  it("key hints go where there is no keyboard, not by the width", () => {
    const hints = block(prompt, "@media (pointer: coarse), (hover: none)");
    expect(hints).toMatch(/\.ygo-key-hint \{\s*display: none;/);
  });
});
