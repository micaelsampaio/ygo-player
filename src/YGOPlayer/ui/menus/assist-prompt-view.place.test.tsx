import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType } from "ygo-core";
import { PromptView } from "./assist-prompt-view";
import type { PromptData } from "../assist-prompt";

// Free: the third and fourth of your Main Monster Zones (a set bit is a taken zone).
const place: PromptData = { player: 0, msg: 18, kind: "place", count: 1, flag: 0xffffffff & ~(1 << 2) & ~(1 << 3) };

function duelWith(options: Record<string, unknown>, cardToPlace: number | null): any {
  return {
    ygo: { options, state: { getCardData: (code: number) => ({ name: `Card ${code}` }) } },
    client: { type: YGOClientType.PLAYER },
    config: { options: {} },
    perspective: { playerIndex: 0 },
    assistController: { setHandPick: () => () => undefined, setPromptDoublePick: () => () => undefined, dropIntent: null, cardToPlace },
    events: { on: () => () => undefined, off: vi.fn(), dispatch: vi.fn() },
    actionManager: { clearAction: vi.fn() },
  };
}
const render = (duel: any, inDialog: boolean) => renderToStaticMarkup(
  <PromptView duel={duel} prompt={place} busy={false} pendingKey={null} respond={vi.fn()} onHover={vi.fn()} inDialog={inDialog} />,
);

describe("PromptView: the zone question", () => {
  it("in a bot duel it is one line: the card, the zone list and Cancel", () => {
    const html = render(duelWith({ botDuel: true, assistedMode: true }, 7), true);
    expect(html.replace(/<[^>]+>/g, "")).toMatch(/^Choose a zone for Card 7▸ ListCancel \(Esc\)$/);
    expect(html).toContain('aria-label="Pick the zone from a list"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("between two players it names the card and offers no Cancel (the engine takes none)", () => {
    const html = render(duelWith({ assistedMode: true }, 7), false);
    expect(html).toContain("Choose a zone for Card 7");
    expect(html).toContain("Pick from a list");
    expect(html).not.toContain("Cancel");
  });
});
