import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

// No browser test opens these on a phone.
it.each([
  ["the replay's slider is 44 px high", "../style/timeline.css", /pointer: coarse\)[^@]*\.timeline \{\s*height: 44px/],
  ["a replay on a phone keeps its slider", "../style/timeline.css", /\.timeline\.timeline-replay \{\s*display: block/],
  ["so does slim mode", "../style/timeline.css", /\.ygo-slim \.timeline:not\(\.timeline-replay\) \{\s*display: none/],
  ["the life point buttons are 44 px high (DU-25)", "./components/player-hud/style.css", /\.ygo-lp-popover \.ygo-btn,[^{]*\{[^}]*min-height: 44px/],
  ["the pile picker's Confirm and Cancel are 44 px high", "./menus/pile-choice/style.css", /pointer: coarse\)[^@]*\.ygo-pile-choice-confirm,\s*[^{]*\.ygo-pile-choice-secondary \{ min-height: 44px/],
])("a finger: %s", (_name, file, rule) => {
  expect(css(file)).toMatch(rule);
});
