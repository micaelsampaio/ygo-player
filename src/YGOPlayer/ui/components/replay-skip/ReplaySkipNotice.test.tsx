import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReplaySkipNotice, ReplaySkipNoticeView, replaySkipMessage, skippedReplayCount } from "./ReplaySkipNotice";
import type { YGODuel } from "../../../core/YGODuel";

const duelWith = (skipped?: unknown[]) => ({ ygo: skipped === undefined ? {} : { skippedReplayCommands: skipped } }) as unknown as YGODuel;

describe("replay skip notice (item 114)", () => {
  it("says how many moves were skipped, never silent", () => {
    expect(replaySkipMessage(0)).toBeNull();
    expect(replaySkipMessage(1)).toMatch(/^1 move of this replay could not be shown/);
    expect(replaySkipMessage(3)).toMatch(/^3 moves of this replay could not be shown/);
  });

  it("reads the count from the core, 0 for a core that doesn't report it", () => {
    expect(skippedReplayCount(duelWith([{}, {}]))).toBe(2);
    expect(skippedReplayCount(duelWith())).toBe(0);
    expect(skippedReplayCount(undefined)).toBe(0);
  });

  it("shows only when something was skipped", () => {
    expect(renderToStaticMarkup(<ReplaySkipNotice duel={duelWith([])} />)).toBe("");
    expect(renderToStaticMarkup(<ReplaySkipNotice duel={duelWith([{}])} />)).toContain("1 move of this replay");
    const html = renderToStaticMarkup(<ReplaySkipNoticeView message="x" onClose={() => {}} />);
    expect(html).toContain('role="status"');
    expect(html).toContain(">Close</button>");
  });
});
