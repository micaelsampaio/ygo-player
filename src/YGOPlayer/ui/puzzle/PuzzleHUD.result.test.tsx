import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PuzzleHUD } from "./PuzzleHUD";
import { nextRequestOf, readPuzzleView } from "./puzzle-state";
import { serverPropsToConfig } from "../../web/component-config";

/** The challenge's panel once the server decided: the word, the reason and the way on. */
const view = (over: Record<string, unknown> = {}) => ({
  roomId: "r1", puzzleId: "p1", name: "Flash", goal: { type: "win" }, goalText: "Win this turn", status: "playing", attempt: 1, ...over,
});
const html = (over: Record<string, unknown>, config: Record<string, unknown> = {}) => renderToStaticMarkup(<PuzzleHUD duel={{
  ygo: { options: { puzzle: view(over) } }, config, events: { on() {}, off() {} }, serverActions: { room: { send() {} } },
} as never} />);

describe("PuzzleHUD's result", () => {
  it("shows the goal and no result before the server's verdict", () => {
    const playing = html({}, { puzzleNext: true });
    expect(playing).toContain("Win this turn");
    expect(playing).not.toMatch(/Solved|Failed|Next challenge|Try again/);
  });

  it("Solved offers the next challenge to a host that has one, and Play again", () => {
    const solved = html({ status: "solved", reason: "You won the duel." }, { puzzleNext: true });
    expect(solved).toMatch(/Solved<.*You won the duel\..*Play again.*Next challenge/s);
    expect(html({ status: "solved" })).not.toContain("Next challenge");
    expect(nextRequestOf(readPuzzleView(view({ status: "solved" }))!)).toEqual({ roomId: "r1", puzzleId: "p1" });
  });

  it("Failed says why and offers Try again, not the next one", () => {
    const failed = html({ status: "failed", reason: "Your turn ended with your opponent still on 1500 LP." }, { puzzleNext: true });
    expect(failed).toMatch(/Failed<.*still on 1500 LP.*Try again/s);
    expect(failed).not.toContain("Next challenge");
  });

  it("the host's word reaches the HUD's config", () => {
    const props = { client: {} as never, cdnUrl: "" };
    expect(serverPropsToConfig({ ...props, puzzleNext: true }).puzzleNext).toBe(true);
    expect(serverPropsToConfig(props).puzzleNext).toBeUndefined();
  });
});
