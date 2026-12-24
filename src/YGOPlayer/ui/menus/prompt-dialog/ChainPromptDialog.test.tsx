import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChainPromptDialog, chainWindowKey, coachHeadline } from "./ChainPromptDialog";
import type { OptionRow } from "../../assist-sections";

const duel: any = { ygo: { state: { getCardData: (code: number) => ({ name: `Card ${code}`, images: { small_url: `/img/${code}.jpg` } }) } } };
const row = (code: number, loc: number, extra: Partial<OptionRow> = {}): OptionRow => ({
  key: `Activate:${code}:0:${loc}`, label: `Card ${code}`, commandType: "Activate", data: { id: code, ctrl: 0, loc, seq: 0 },
  code, count: 1, highlight: true, tone: "quick", ...extra,
});
const pass: OptionRow = { key: "pass", label: "Don't respond", commandType: "Pass", data: {}, count: 1, highlight: false };

function render(rows: OptionRow[], props: Partial<Parameters<typeof ChainPromptDialog>[0]> = {}) {
  return renderToStaticMarkup(
    <ChainPromptDialog duel={duel} title="Respond to X" rows={rows} chainLength={1} respondingTo="Beatrice" busy={false} pendingKey={null}
      choose={vi.fn()} onHover={vi.fn()} {...props} />,
  );
}

describe("ChainPromptDialog", () => {
  it("asks Master Duel's question with the card name highlighted", () => {
    const html = render([row(1, 0x02), pass]);
    expect(html).toContain('<span>The effect of </span><span class="ygo-md-prompt-keyword">&quot;Beatrice&quot;</span><span> is activated.');
    expect(html).toContain('role="dialog"');
    expect(html).toContain("ygo-assist-prompt-dialog");
  });

  it("groups the chainable cards by location, field first", () => {
    const html = render([row(1, 0x02), row(2, 0x08), row(3, 0x02, { count: 2 }), pass]);
    const groups = [...html.matchAll(/aria-label="(Field|Hand|GY)"/g)].map((m) => m[1]);
    expect(groups).toEqual(["Field", "Hand"]);
    expect([...html.matchAll(/src="\/img\/(\d+)\.jpg"/g)].map((m) => m[1])).toEqual(["2", "1", "3"]);
    expect(html).toContain("×2");
  });

  it("has Don't respond (the pass row) as the default, and a disabled Effect Activation until a card is picked", () => {
    const html = render([row(1, 0x02), row(2, 0x02), pass]);
    expect(html).toMatch(/title="Don&#x27;t respond \(Space, or right-click the board\)" class="ygo-md-prompt-button is-primary ygo-md-dont-respond"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*class="ygo-md-prompt-button is-secondary"[^>]*>.*Effect Activation/);
    expect(html).not.toContain("Cancel");
  });

  it("a single card to chain starts picked: Effect Activation is enabled", () => {
    const html = render([row(1, 0x02), pass]);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*class="ygo-md-prompt-button is-secondary"[^>]*>.*Effect Activation/);
    expect(html).toMatch(/Effect Activation/);
  });

  it("has no Don't respond when the chain can't be passed", () => {
    expect(render([row(1, 0x02)])).not.toContain("ygo-md-dont-respond");
  });

  it("players new to bot duels see the 10 s countdown, said once for screen readers", () => {
    const html = render([row(1, 0x02), pass], { autoPassSeconds: 10 });
    expect(html).toContain("Letting it continue in 10 s. Tap anything to take your time.");
    expect(html).toContain("Don&#x27;t respond (10)");
    expect(html).toMatch(/role="status" aria-live="polite">If you do nothing, Don&#x27;t respond is picked in 10 seconds\./);
    expect(html).toContain('style="animation-duration:10s"');
  });

  it("no countdown for the rest, or when the window can't be passed", () => {
    expect(render([row(1, 0x02), pass])).not.toContain("Letting it continue");
    expect(render([row(1, 0x02)], { autoPassSeconds: 10 })).not.toContain("Letting it continue");
  });

  it("shows the coach's tips per card, and says when there's nothing to quote", () => {
    const coach = { tagsFor: (r: OptionRow) => (r.code === 1 ? ["they won 41% when Card 1 answered Beatrice (230 games)", "denies them 1 card"] : []), keyNote: null, answering: true };
    const html = render([row(1, 0x02), row(2, 0x02), pass], { coach });
    expect(html).toContain("Coach");
    expect(html).toContain("<strong>Card 1</strong>: they won 41% when Card 1 answered Beatrice (230 games)</div>");
    expect(html).not.toContain("denies them 1 card"); // behind More
    expect(html).toContain(">More</button>");
    expect(html).not.toContain("<strong>Card 2</strong>");
    const empty = render([row(2, 0x02), pass], { coach: { ...coach, tagsFor: () => [] } });
    expect(empty).toContain("No replay stats for answering Beatrice yet.");
    expect(render([row(1, 0x02), pass])).not.toContain("ygo-md-coach-tips");
  });

  it("the coach's first sentence is the shortest that says what a card does; the replay share only when there is nothing else (DU-49)", () => {
    const share = "~100% pick this in similar replays";
    const tips = [
      { key: "a", name: "Raigeki Break", tags: ["stops 1 Spell/Trap they'd keep on the field, puts Igknight Squire in your GY", share] },
      { key: "b", name: "Mystical Space Typhoon", tags: ["stops 1 Spell/Trap they'd keep on the field"] },
    ];
    expect(coachHeadline(tips, "Beatrice is a key card.")).toEqual({ name: "Mystical Space Typhoon", text: "stops 1 Spell/Trap they'd keep on the field" });
    expect(coachHeadline([{ ...tips[0], tags: [share] }], "Beatrice is a key card.")).toEqual({ name: null, text: "Beatrice is a key card." });
    expect(coachHeadline([{ ...tips[0], tags: [share] }], null)).toEqual({ name: "Raigeki Break", text: share });
    expect(coachHeadline([], null)).toBeNull();
  });

  it("the note on how the share was estimated is folded, not in the countdown's window", () => {
    const coach = { tagsFor: () => ["~100% pick this in similar replays"], keyNote: null, answering: true };
    const html = render([row(1, 0x02), pass], { coach, autoPassSeconds: 10 });
    expect(html).toContain("~100% pick this in similar replays");
    expect(html).not.toContain("Estimated by a model");
    expect(html).toContain(">More</button>");
  });

  it("triggers and Quick Effects together: two groups and the order note", () => {
    const html = render([row(1, 0x02), row(2, 0x02), pass], { isTrigger: (r) => r.code === 2 });
    expect(html).toContain('aria-label="Trigger effects"');
    expect(html).toContain('aria-label="Quick effects"');
    expect(html).toContain("Triggers go on the chain first");
    expect(html.indexOf("/img/2.jpg")).toBeLessThan(html.indexOf("/img/1.jpg"));
    // Only one kind: one group as before.
    expect(render([row(1, 0x02), row(2, 0x02), pass], { isTrigger: () => true })).not.toContain("Triggers go on the chain first");
  });

  it("an open window's pass is Don't respond too (one label everywhere)", () => {
    const html = render([row(1, 0x02), pass], { openWindow: true });
    expect(html).toContain(">Don&#x27;t respond");
    expect(html).not.toContain(">Continue");
  });

  describe("one window, one countdown (item 27)", () => {
    const rows = () => [row(1, 0x02), pass];
    it("the window's key is the decision and its cards, not the row objects", () => {
      expect(chainWindowKey(3, "Respond to X", rows())).toBe(chainWindowKey(3, "Respond to X", rows()));
      expect(chainWindowKey(3, "Respond to X", rows())).not.toBe(chainWindowKey(4, "Respond to X", rows()));
    });
    it("mounted again for the same decision, it carries on from where it was", () => {
      const key = chainWindowKey(3, "Respond to X", rows());
      const countdownMemory = { current: { key, seconds: 10, state: { remaining: 6, stopped: false, fired: false } } };
      const html = render(rows(), { autoPassSeconds: 10, decisionId: 3, countdownMemory });
      expect(html).toContain("Letting it continue in 6 s.");
      expect(html).toContain("Don&#x27;t respond (6)");
    });
    it("a touched window stays stopped when mounted again", () => {
      const key = chainWindowKey(3, "Respond to X", rows());
      const countdownMemory = { current: { key, seconds: 10, state: { remaining: 7, stopped: true, fired: false } } };
      const html = render(rows(), { autoPassSeconds: 10, decisionId: 3, countdownMemory });
      expect(html).not.toContain("respond (7)");
      expect(html).toContain("Countdown stopped. Take your time.");
    });
    it("stopped, its line is hidden but keeps its space: the press that stops it must not move the cards", () => {
      const key = chainWindowKey(3, "Respond to X", rows());
      const at = (stopped: boolean) => {
        const html = render(rows(), { autoPassSeconds: 10, decisionId: 3, countdownMemory: { current: { key, seconds: 10, state: { remaining: 7, stopped, fired: false } } } });
        return /<div class="ygo-md-autopass"([^>]*)>(.*?)<\/div>/.exec(html);
      };
      const running = at(false);
      const stopped = at(true);
      expect(running?.[1]).not.toContain("visibility");
      expect(stopped?.[1]).toContain("visibility:hidden");
      expect(stopped?.[2]).toBe(running?.[2]);
    });
    it("a new decision (even one that looks the same) gets a fresh countdown", () => {
      const countdownMemory = { current: { key: chainWindowKey(3, "Respond to X", rows()), seconds: 10, state: { remaining: 2, stopped: false, fired: false } } };
      const html = render(rows(), { autoPassSeconds: 10, decisionId: 4, countdownMemory });
      expect(html).toContain("Don&#x27;t respond (10)");
    });
  });
});
