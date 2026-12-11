import { describe, expect, it } from "vitest";
import { type CardData, JSONCommand, YGOClientType, YGOCore, type YGOReplayData } from "ygo-core";
import { LocalYGOPlayerClient } from "../network/local-server/local-client";
import { LocalYGOPlayerServer } from "../network/local-server/local-server";
import type { YGOPlayerStartReplayProps } from "../types";
import { replayPropsToConfig } from "./component-config";

/**
 * Item 114-P3: a saved replay carries no options, so the viewer used to start
 * every replay with player 1 as turn player, also when player 2 went first.
 * ygo-core now reads who went first from the saved coin toss; options the
 * host passes still win. Card ids are synthetic.
 */
const card = (id: number) =>
  ({ id, name: `Card ${id}`, type: "Effect Monster", frameType: "effect", desc: "", typeline: ["Effect"], level: 4, atk: 1000, def: 1000 }) as unknown as CardData;
const deck = (base: number) => Array.from({ length: 40 }, (_, i) => card(base + i));
const decks = () => [
  { mainDeck: deck(930000), extraDeck: [] },
  { mainDeck: deck(931000), extraDeck: [] },
];

/** The saved replay of a live duel where player 2 won the toss and went first. */
function playerTwoFirstReplay(): YGOReplayData {
  const live = new YGOCore({
    players: decks().map((d, i) => ({ name: `p${i}`, ...d })),
    options: { shuffleDecks: false, goingFirstPlayer: 1, turnOrder: { winner: 1 } },
  } as never);
  live.start();
  live.exec(new JSONCommand({ type: "PlayerPriorityCommand", data: { player: 0 } }) as never);
  live.exec(new JSONCommand({ type: "PlayerPriorityCommand", data: { player: 1 } }) as never);
  return live.getReplayData() as unknown as YGOReplayData;
}

function openReplay(options?: YGOPlayerStartReplayProps["options"]) {
  const config = replayPropsToConfig({
    cdnUrl: "https://cdn.example",
    decks: decks() as unknown as YGOPlayerStartReplayProps["decks"],
    replay: playerTwoFirstReplay(),
    ...(options ? { options } : {}),
  } as YGOPlayerStartReplayProps);
  const client = new LocalYGOPlayerClient("p0", YGOClientType.PLAYER);
  return new LocalYGOPlayerServer(client, config as never).game.ygo;
}

describe("replay viewer: who went first (item 114-P3)", () => {
  it("a player-2-first replay opens with player 2 as turn player", () => {
    const ygo = openReplay();
    expect(ygo.state.turnPlayer).toBe(1);
    expect(ygo.options.goingFirstPlayer).toBe(1);
    expect(ygo.skippedReplayCommands).toEqual([]);
  });

  it("options the host passes win over the saved coin toss", () => {
    const ygo = openReplay({ goingFirstPlayer: 0 } as YGOPlayerStartReplayProps["options"]);
    expect(ygo.state.turnPlayer).toBe(0);
    expect(ygo.options.goingFirstPlayer).toBe(0);
  });
});
