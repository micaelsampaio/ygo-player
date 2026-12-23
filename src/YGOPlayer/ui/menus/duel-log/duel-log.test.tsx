import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { YGODuelEvents } from "ygo-core";
import { EventBus } from "../../../scripts/event-bus";
import type { YGODuelUIEvents } from "../../../core/YGODuelUIEvents";
import type { YGODuel } from "../../../core/YGODuel";
import { subscribeDuelLogs } from "./duel-log-subscription";
import { DefaultLogRow, targetName } from "./default-log";
import { DuelLogMenu, isPartOfItsActivation, isSetByMove, targetsOf } from "./duel-log";
import { DuelPerspectiveContext } from "../../duel-perspective";

const duelWithBus = () => ({ events: new EventBus<YGODuelUIEvents>() });

describe("duel log subscription", () => {
  it("passes the core's own log array (no copy) and stops on cleanup", () => {
    const duel = duelWithBus();
    const onLogs = vi.fn();
    const off = subscribeDuelLogs(duel, onLogs);
    const logs: YGODuelEvents.DuelLog[] = [{ type: YGODuelEvents.LogType.Note, player: 0, commandId: 1 }];

    duel.events.dispatch("logs-updated", logs);
    expect(onLogs).toHaveBeenCalledWith(logs);
    expect(onLogs.mock.calls[0][0]).toBe(logs);

    off();
    duel.events.dispatch("logs-updated", logs);
    expect(onLogs).toHaveBeenCalledTimes(1);
  });
});

describe("duel log subscription, opened again", () => {
  it("passes the logs the duel already has (a refresh replayed them before the menu mounted)", () => {
    const logs: YGODuelEvents.DuelLog[] = [{ type: YGODuelEvents.LogType.Note, player: 0, commandId: 1 }];
    const duel = { ...duelWithBus(), ygo: { duelLog: { logs } } };
    const onLogs = vi.fn();
    subscribeDuelLogs(duel, onLogs);
    expect(onLogs).toHaveBeenCalledWith(logs);
  });
});

describe("DefaultLogRow", () => {
  const perspective = { getPlayerCssIndex: (p: number) => p };
  const render = (log: Parameters<typeof DefaultLogRow>[0]["log"], card: object | null) => {
    const ygo = { state: { getCardData: vi.fn(() => card) } };
    const duel = { createCdnUrl: (p: string) => p, cardBackUrl: () => "/images/card_back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url }, events: { dispatch: vi.fn() }, gameActions: { setSelectedCard: vi.fn() } };
    const html = renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective as never}>
        <DefaultLogRow log={log} duel={duel as unknown as YGODuel} ygo={ygo as never} />
      </DuelPerspectiveContext.Provider>,
    );
    return { html, getCardData: ygo.state.getCardData };
  };

  it("shows just the type when the log has no card", () => {
    const { html, getCardData } = render({ type: YGODuelEvents.LogType.ShuffleDeck, player: 0, commandId: 1 }, null);
    expect(html).toContain("Shuffle Deck");
    expect(getCardData).not.toHaveBeenCalled();
  });

  it("shows the card and both zones of a move", () => {
    const card = { name: "Dark Magician", images: { small_url: "dm.jpg" } };
    const { html } = render({ type: "Send To GY", player: 0, commandId: 2, id: 46986414, originZone: "M-1", zone: "GY" }, card);
    expect(html).toContain("Dark Magician");
    expect(html).toContain("dm.jpg");
    expect(html).toContain("ygo-icon-game-zone-arrow");
  });
});

describe("isRevealOfItsToHand", () => {
  it("hides a search's reveal right after its To Hand, nothing else", async () => {
    const { isRevealOfItsToHand } = await import("./duel-log");
    const logs = [
      { type: "To Hand", id: 1 },
      { type: "Reveal", id: 1 },
      { type: "Reveal", id: 1 },
      { type: "To Hand", id: 2 },
      { type: "Reveal", id: 3 },
    ] as any[];
    expect(logs.map((_, i) => isRevealOfItsToHand(logs, i))).toEqual([false, true, false, false, false]);
  });
});

describe("isPartOfItsActivation", () => {
  it("hides a Spell's move to its zone right before it activates there, and a Set card's flip right after", async () => {
    const { isPartOfItsActivation } = await import("./duel-log");
    const logs = [
      { type: "Move Card", id: 6153210, originZone: "H-1", zone: "S-1" }, // Ketu Dracotail from the hand
      { type: "Activate", id: 6153210, originZone: "H-1", zone: "S-1" },
      { type: "Activate", id: 5431722, zone: "S-2" }, // Dracotail Flame, Set
      { type: "Change Card Position", id: 5431722, originZone: "S-2" },
      { type: "Send To GY", id: 5431722, originZone: "S-2", zone: "GY" },
    ] as any[];
    expect(logs.map((_, i) => isPartOfItsActivation(logs, i))).toEqual([true, false, false, true, false]);
  });

  it("keeps a move or flip that isn't that card's activation", async () => {
    const { isPartOfItsActivation } = await import("./duel-log");
    const logs = [
      { type: "Move Card", id: 1, originZone: "H-1", zone: "S-1" },
      { type: "Activate", id: 2, zone: "S-3" }, // another card
      { type: "Change Card Position", id: 3, originZone: "M-1" }, // not right after its activation
      { type: "Move Card", id: 4, originZone: "H-2", zone: "S-4" },
      { type: "Activate", id: 4, zone: "S-5" }, // activated somewhere else
    ] as any[];
    expect(logs.map((_, i) => isPartOfItsActivation(logs, i))).toEqual([false, false, false, false, false]);
  });
});

describe("isSetByMove", () => {
  const move = { type: YGODuelEvents.LogType.MoveCard, player: 0, commandId: 1, id: 7, originZone: "GY", zone: "S-2", position: "faceup" };
  const flip = { type: YGODuelEvents.LogType.ChangeCardPosition, player: 0, commandId: 2, id: 7, originZone: "S-2", position: "facedown" };
  const logs = (...l: object[]) => l as YGODuelEvents.DuelLog[];

  it("folds an effect's Set (move face-up, then flip face-down) into the move", () => {
    expect(isSetByMove(logs(move, flip), 0)).toBe(true);
  });
  it("leaves a move and flip of different cards or zones as they are", () => {
    expect(isSetByMove(logs(move, { ...flip, id: 8 }), 0)).toBe(false);
    expect(isSetByMove(logs(move, { ...flip, originZone: "S-3" }), 0)).toBe(false);
    expect(isSetByMove(logs(move, { ...flip, position: "faceup" }), 0)).toBe(false);
    expect(isSetByMove(logs(move), 0)).toBe(false);
  });
});

describe("an activation's targets in its row", () => {
  const act = (player: number, id: number) => ({ type: YGODuelEvents.LogType.Activate, player, commandId: 1, id }) as YGODuelEvents.DuelLog;
  const target = (player: number, id: number) => ({ type: YGODuelEvents.LogType.Target, player, commandId: 2, id, originZone: "M-1" }) as YGODuelEvents.DuelLog;
  const other = { type: YGODuelEvents.LogType.SpecialSummon, player: 1, commandId: 3 } as YGODuelEvents.DuelLog;

  it("takes the Target logs right after it, by the same player", () => {
    const logs = [other, act(1, 10), target(1, 20), target(1, 21), other];
    expect(targetsOf(logs, 1)).toEqual([{ id: 20, zone: "M-1" }, { id: 21, zone: "M-1" }]);
    expect(targetsOf(logs, 0)).toEqual([]);
  });

  it("or right before it (shown at once), unless another activation owns them", () => {
    expect(targetsOf([other, target(1, 20), act(1, 10)], 2)).toEqual([{ id: 20, zone: "M-1" }]);
    const owned = [act(1, 9), target(1, 20), act(1, 10)];
    expect(targetsOf(owned, 2)).toEqual([]);
    expect(targetsOf(owned, 0)).toEqual([{ id: 20, zone: "M-1" }]);
  });

  it("not the other player's targets", () => {
    expect(targetsOf([act(1, 10), target(0, 20)], 0)).toEqual([]);
  });

  it("the row names them", () => {
    const ygo: any = { state: { getCardData: (id: number) => ({ id, name: id === 20 ? "Dracotail Arthalion" : "S:P Little Knight", images: { small_url: "/x.jpg" } }) } };
    const duel: any = { createCdnUrl: (p: string) => p, cardBackUrl: () => "/images/card_back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url }, gameActions: { setSelectedCard: vi.fn() } };
    const perspective: any = { getPlayerCssIndex: (p: number) => p, isPlayerPOV: () => true };
    const html = renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective}>
        <DefaultLogRow duel={duel} ygo={ygo} log={{ type: "Activate", player: 1, commandId: 1, id: 10, zone: "M-1", position: "faceup-attack", chainLink: 1, targets: [{ id: 20 }] } as never} />
      </DuelPerspectiveContext.Provider>,
    );
    expect(html).toContain("targets Dracotail Arthalion");
  });
});

describe("a face-down target in the activation's row (Nobleman of Crossout)", () => {
  const nameOf = (id: number) => (id === 54652250 ? "Man-Eater Bug" : id === 0 ? "Unknown Card" : `Card ${id}`);

  it("is \"a Set card\" when it is the opponent's face-down card, even if the client knows it", () => {
    expect(targetName({ id: 54652250, zone: "M2-2", position: "facedown" }, { viewer: 0, seesOpponentCards: false, nameOf })).toBe("a Set card");
    expect(targetName({ id: 0, zone: "M2-2", position: "facedown" }, { viewer: 0, seesOpponentCards: false, nameOf })).toBe("a Set card");
    expect(targetName({ id: 0, zone: "H2-1" }, { viewer: 0, seesOpponentCards: false, nameOf })).toBe("a card");
    // A spectator (viewer -1) doesn't see either side's Set cards.
    expect(targetName({ id: 54652250, zone: "M-2", position: "facedown" }, { viewer: -1, seesOpponentCards: false, nameOf })).toBe("a Set card");
  });

  it("names the viewer's own face-down card, a face-up target, and every card when the duel shows them", () => {
    expect(targetName({ id: 54652250, zone: "M-2", position: "facedown" }, { viewer: 0, seesOpponentCards: false, nameOf })).toBe("Man-Eater Bug");
    expect(targetName({ id: 54652250, zone: "M2-2", position: "faceup-attack" }, { viewer: 0, seesOpponentCards: false, nameOf })).toBe("Man-Eater Bug");
    expect(targetName({ id: 54652250, zone: "M2-2", position: "facedown" }, { viewer: 0, seesOpponentCards: true, nameOf })).toBe("Man-Eater Bug");
  });

  it("the row reads \"targets a Set card\", and targetsOf keeps the target's position", () => {
    const logs = [
      { type: YGODuelEvents.LogType.Activate, player: 0, commandId: 1, id: 71044499, originZone: "H-1", zone: "S-1" },
      { type: YGODuelEvents.LogType.Target, player: 0, commandId: 2, id: 54652250, originZone: "M2-2", position: "facedown" },
    ] as unknown as YGODuelEvents.DuelLog[];
    const targets = targetsOf(logs, 0);
    expect(targets).toEqual([{ id: 54652250, zone: "M2-2", position: "facedown" }]);
    const ygo: any = { state: { getCardData: (id: number) => ({ id, name: nameOf(id), images: { small_url: "/x.jpg" } }) } };
    const duel: any = { createCdnUrl: (p: string) => p, cardBackUrl: () => "/images/card_back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url }, gameActions: { setSelectedCard: vi.fn() }, config: { options: {} } };
    const perspective: any = { getPlayerCssIndex: (p: number) => p, isPlayerPOV: () => true, playerIndex: 0 };
    const html = renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective}>
        <DefaultLogRow duel={duel} ygo={ygo} log={{ ...logs[0], position: "faceup", chainLink: 1, targets } as never} />
      </DuelPerspectiveContext.Provider>,
    );
    expect(html).toContain("targets a Set card");
    expect(html).not.toContain("Man-Eater Bug");
  });
});

describe("an activation's row: the effect it activated (item 54)", () => {
  const ALTERNATOR = {
    id: 59921227, name: "Blitzclique - Alternator", frameType: "trap", race: "Continuous", images: { small_url: "/x.jpg" },
    desc: "Monsters your opponent controls lose 300 ATK/DEF for each Thunder monster you control. You can only use each of the following effects of \"Blitzclique - Alternator\" once per turn. You can shuffle 1 other \"Blitzclique\" card from your hand or face-up field into the Deck; add 1 Thunder monster with a different name from your Deck to your hand. You can banish this card from your GY; add 1 \"Blitzclique\" Spell or \"Kowloon, Citadel of the Sky\" from your Deck to your hand.",
  };
  const row = (log: object, card: object | null) => {
    const ygo: any = { state: { getCardData: () => card } };
    const duel: any = { createCdnUrl: (p: string) => p, cardBackUrl: () => "/images/card_back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url }, gameActions: { setSelectedCard: vi.fn() }, config: { options: {} } };
    const perspective: any = { getPlayerCssIndex: (p: number) => p, isPlayerPOV: () => true, playerIndex: 0 };
    return renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective}>
        <DefaultLogRow duel={duel} ygo={ygo} log={{ type: "Activate", player: 1, commandId: 1, id: 59921227, ...log } as never} />
      </DuelPerspectiveContext.Provider>,
    );
  };

  it("CL 2, a Set Trap flipped: its card activation's text, not the card's first effects", () => {
    const html = row({ zone: "S2-2", previousPosition: "facedown", position: "faceup", chainLink: 2 }, ALTERNATOR);
    expect(html).toContain("ygo-duel-log-effect-text");
    expect(html).toContain("lose 300 ATK/DEF for each Thunder monster");
    expect(html).not.toContain("You can shuffle");
  });

  it("from the GY: its GY effect", () => {
    const html = row({ zone: "GY2", previousPosition: "faceup", position: "faceup", chainLink: 1 }, ALTERNATOR);
    expect(html).toContain("You can banish this card from your GY");
    expect(html).not.toContain("lose 300 ATK/DEF");
  });

  it("hidden info: no text for a card the viewer can't see, nor for a face-down row", () => {
    expect(row({ zone: "S2-2", position: "faceup", chainLink: 1 }, null)).not.toContain("ygo-duel-log-effect-text");
    expect(row({ zone: "S2-2", position: "faceup", chainLink: 1 }, { ...ALTERNATOR, id: 0, name: "" })).not.toContain("ygo-duel-log-effect-text");
    const faceDown = row({ zone: "M2-1", position: "facedown", chainLink: 1 }, ALTERNATOR);
    expect(faceDown).not.toContain("ygo-duel-log-effect-text");
    expect(faceDown).not.toContain("Thunder");
  });

  it("other rows get no effect text", () => {
    expect(row({ type: "Send To GY", zone: "GY2" }, ALTERNATOR)).not.toContain("ygo-duel-log-effect-text");
  });
});

describe("duel log rows stay still (render cost)", () => {
  it("an activation's row gets the same log object while its targets don't change", async () => {
    const { withTargets } = await import("./duel-log");
    const log = { type: YGODuelEvents.LogType.Activate, player: 1, commandId: 1, id: 10 } as YGODuelEvents.DuelLog;
    const a = withTargets(log, [{ id: 20, zone: "M-1" }]);
    expect(withTargets(log, [{ id: 20, zone: "M-1" }])).toBe(a);
    expect(withTargets(log, [{ id: 20, zone: "M-1" }, { id: 21 }])).not.toBe(a);
    expect(withTargets(log, [])).toBe(log);
  });

  it("a folded Set row gets the same log object every time", async () => {
    const { asSetLog } = await import("./duel-log");
    const log = { type: YGODuelEvents.LogType.MoveCard, player: 0, commandId: 1, id: 10 } as YGODuelEvents.DuelLog;
    expect(asSetLog(log)).toBe(asSetLog(log));
    expect((asSetLog(log) as { type: string }).type).toBe("Set");
  });

  it("renders no rows while the log is closed, and its rows when open", async () => {
    const { DuelLogMenu } = await import("./duel-log");
    const logs = [{ type: YGODuelEvents.LogType.DuelTurn, player: 0, commandId: 1, turn: 1 } as YGODuelEvents.DuelLog];
    const duel = { events: new EventBus<YGODuelUIEvents>(), ygo: { duelLog: { logs }, state: { getCardData: () => null } } } as unknown as YGODuel;
    const perspective: any = { getPlayerCssIndex: (p: number) => p, isPlayerPOV: () => true };
    const render = (menus: unknown[]) => renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={perspective}><DuelLogMenu duel={duel} menus={menus as never} /></DuelPerspectiveContext.Provider>,
    );
    expect(render([])).not.toContain("ygo-duel-log-row");
    expect(render([{ group: "game-overlay", type: "duel-log", visible: true }])).toContain("ygo-duel-log-row");
  });
});

describe("a scale and a Pendulum Summon in the log (DU-09, DU-12)", () => {
  const SCALE = { id: 1, name: "Dragonpulse Magician", frameType: "effect_pendulum", type: "Pendulum Effect Monster", desc: "[ Pendulum Effect ]\nOnce per turn: destroy it.", images: { small_url: "dp.jpg" } };
  const SPELL = { id: 2, name: "Mystical Space Typhoon", frameType: "spell", type: "Spell Card", desc: "Destroy 1 Spell/Trap.", images: { small_url: "mst.jpg" } };
  const logHtml = (logs: object[]) => {
    const duel = {
      events: new EventBus<YGODuelUIEvents>(),
      createCdnUrl: (p: string) => p, cardBackUrl: () => "back.png", assets: { cardImageUrl: (c: { images: { small_url: string } }) => c.images.small_url },
      gameActions: {}, ygo: { duelLog: { logs }, state: { getCardData: (id: number) => [SCALE, SPELL].find((c) => c.id === id) ?? null } },
    };
    return renderToStaticMarkup(
      <DuelPerspectiveContext.Provider value={{ getPlayerCssIndex: (p: number) => p, playerIndex: 0 } as never}>
        <DuelLogMenu duel={duel as unknown as YGODuel} menus={[{ group: "game-overlay", type: "duel-log", visible: true }]} />
      </DuelPerspectiveContext.Provider>,
    );
  };
  const scale = { type: "Activate", player: 0, commandId: 1, id: 1, originZone: "H-1", zone: "S-1", position: "faceup", chainLink: 1, effect: { desc: "1160" } };
  const resolved = (links: number) => ({ type: YGODuelEvents.LogType.ChainResolved, player: 0, commandId: 9, links });

  it("a scale alone: placed, without a chain, a link or the text of an effect nobody used", () => {
    const html = logHtml([{ type: YGODuelEvents.LogType.DuelTurn, player: 0, commandId: 0, turn: 1 }, scale, resolved(1)]);
    expect(html).toContain("Placed in the Pendulum Zone");
    for (const wrong of ["Chain Link", "Chain resolved", "Activate", "Once per turn"]) expect(html).not.toContain(wrong);
    // The turn's row stays in sight.
    expect(html).toContain("ygo-duel-log-turn");
  });

  it("with a card chained to it, it is Chain Link 1 and the chain's end is listed", () => {
    const html = logHtml([scale, { type: "Activate", player: 1, commandId: 2, id: 2, zone: "S2-1", position: "faceup", chainLink: 2 }, resolved(2)]);
    expect(html).toContain("Chain Link 1");
    expect(html).toContain("Chain Link 2");
    expect(html).toContain("Chain resolved (2 links)");
  });

  it("a monster that came with a Pendulum Summon says so; any other Special Summon keeps its name", () => {
    const summon = (more: object) => logHtml([{ type: "Special Summon", player: 1, commandId: 3, id: 1, originZone: "H2-1", zone: "M2-1", position: "faceup-attack", ...more }]);
    expect(summon({ reason: "Pendulum Summon" })).toContain("Pendulum Summon");
    expect(summon({ reason: "Pendulum Summon" })).not.toContain("Special Summon");
    expect(summon({})).toContain("Special Summon");
  });
});
