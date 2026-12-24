import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { YGOClientType } from "ygo-core";
import type { YGODuel } from "../../core/YGODuel";
import type { YGOEndGameInfo } from "../../domain/end-game";
import { DuelEndGameOverlay } from "./duel-endgame-overlay";

function duelOf(info: YGOEndGameInfo = {}, { type = YGOClientType.PLAYER, lp = [8000, 0], options = {} }: { type?: YGOClientType; lp?: number[]; options?: object } = {}) {
  return {
    client: { type }, config: { endGameActions: ["save-replay", "rematch", "back-to-lobby"], endGameActionLabels: { "back-to-lobby": "Back to Play" } },
    endGameInfo: info, surrendered: false, perspective: { isPlayer: (seat: number) => seat === 0 },
    events: { on: () => {}, off: () => {}, dispatch: () => {} },
    ygo: { options, getField: (seat: number) => ({ player: { name: ["Ana", "Rui"][seat] }, lp: lp[seat], mainDeck: [] }) },
  } as unknown as YGODuel;
}
const text = (duel: YGODuel, loser: number | null) => renderToStaticMarkup(<DuelEndGameOverlay duel={duel} loser={loser} />).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");

describe("<DuelEndGameOverlay>", () => {
  it("says who won and why", () => {
    expect(text(duelOf(), 1)).toMatch(/^\|Victory\|Rui&#x27;s life points reached 0\.\|/);
    expect(text(duelOf({}, { type: YGOClientType.SPECTATOR, lp: [8000, 8000] }), 1)).toMatch(/^\|Ana wins\|Rui surrendered\.\|/);
  });

  it("tells who watches a bot duel no reason it can't know: a surrender looks like an end by the rules", () => {
    const watched = text(duelOf({}, { type: YGOClientType.SPECTATOR, lp: [8000, 8000], options: { botDuel: true } }), 0);
    expect(watched).toMatch(/^\|Rui wins\|/);
    expect(watched).not.toMatch(/rules|surrendered|card left/);
  });

  it("shows the host's reason, score, note and button text", () => {
    const shown = text(duelOf({ reason: "Rui left the duel.", score: "Match score: Ana 2, Rui 1", note: "Good games.", actionLabels: { rematch: "Rui wants a rematch: Accept" } }), 1);
    expect(shown).toContain("|Rui left the duel.|Match score: Ana 2, Rui 1|Good games.|");
    expect(shown).toContain("|Rui wants a rematch: Accept|Back to Play|");
    expect(shown).not.toContain("life points");
  });

  it("drops the next steps when the host says so, and keeps the log and the board", () => {
    expect(text(duelOf({ actions: [] }), 1)).toMatch(/\|View Duel Log\|See the Board\|$/);
    expect(text(duelOf({ actions: [] }), 1)).not.toContain("Rematch");
  });

  it("a duel without a winner is just over", () => {
    expect(text(duelOf({ reason: "Both players left." }), null)).toMatch(/^\|Duel over\|Both players left\.\|/);
  });

  it("no button colour uses color-mod(), which no browser knows (the button went blank under the mouse)", () => {
    expect(readFileSync(resolve(__dirname, "../../style/buttons.css"), "utf8")).not.toContain("color-mod(");
  });
});
