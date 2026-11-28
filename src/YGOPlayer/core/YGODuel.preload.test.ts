/* eslint-disable @typescript-eslint/no-explicit-any -- the duel's parts are hand-rolled stubs */
/** preloadOpeningHand: the local player's hand textures are asked for first, nothing else. */
import { describe, expect, it, vi } from "vitest";
import { YGODuel } from "./YGODuel";

const card = (id: number) => ({ id, images: { small_url: `cdn/images/cards/${id}.jpg` } });

function stubDuel(playerIndex: number, hands: unknown[][]) {
  const duel: any = Object.create(YGODuel.prototype);
  const getCardTexture = vi.fn();
  Object.defineProperty(duel, "perspective", { value: { playerIndex } });
  duel.assets = { getCardTexture };
  duel.ygo = { state: { fields: hands.map(hand => ({ hand })) } };
  return { duel: duel as YGODuel, getCardTexture };
}

describe("YGODuel.preloadOpeningHand", () => {
  it("requests the local player's hand cards, not the opponent's", () => {
    const { duel, getCardTexture } = stubDuel(1, [[card(1)], [card(2), card(3)]]);
    duel.preloadOpeningHand();
    expect(getCardTexture.mock.calls.map(([c]) => c.id)).toEqual([2, 3]);
  });

  it("a spectator (-1) preloads player 1's side; no core or no hand is a no-op", () => {
    const spectator = stubDuel(-1, [[card(1)], []]);
    spectator.duel.preloadOpeningHand();
    expect(spectator.getCardTexture).toHaveBeenCalledTimes(1);

    const empty = stubDuel(0, [[{ id: 0 }]]);
    empty.duel.preloadOpeningHand();
    (empty.duel as any).ygo = undefined;
    empty.duel.preloadOpeningHand();
    expect(empty.getCardTexture).not.toHaveBeenCalled();
  });
});
