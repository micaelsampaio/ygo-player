import { describe, expect, it } from "vitest";
import { YGODuelEvents } from "ygo-core";
import { activatedEffectRanges, activatedEffectText } from "./activated-effect";
import { applyActivationOption, readActivationOption } from "./activation-option";
import { roomEventFor } from "../core/room-events";
import { updateActivationBanners } from "../ui/components/activation-banner/activation-banner";

/** Item 66 addendum: the option an activation chose, arriving after its Activate (duel:activation-option). */
const VIDOLIUM = {
  id: 70488851, name: "Vidolium the Unstable Power Patron of Unity", frameType: "effect_pendulum", race: "Fiend",
  desc: "[ Pendulum Effect ] \r\nYou can activate 1 of these effects;\r\n● Destroy this card, and if you do, Special Summon 1 \"Power Patron\" monster from your hand or GY.\r\n● Destroy this card, also for the rest of this turn, \"Power Patron\" monsters you control whose original Level is 12 gain 5000 ATK.\r\nYou can only use this effect of \"Vidolium the Unstable Power Patron of Unity\" once per turn.\r\n\r\n[ Monster Effect ] \r\nCannot be Normal Summoned/Set. Must be Special Summoned (from your Extra Deck or GY) by returning 3 monsters (1 Fusion, 1 Synchro, and 1 Xyz) from your face-up field and/or GY to the Extra Deck. Unaffected by monster effects, except \"Power Patron\" monsters. If this card is added to your Extra Deck face-up: You can add 1 \"Power Patron\" card from your Deck to your hand. You can only use this effect of \"Vidolium the Unstable Power Patron of Unity\" once per turn. If this card is Special Summoned: Banish (face-down) all cards in the GYs.",
};
const desc = (n: number) => String(VIDOLIUM.id * 2 ** 20 + n);
const activateLog = (commandId: number, effect?: object) => ({
  type: YGODuelEvents.LogType.Activate, commandId, player: 1, id: VIDOLIUM.id, zone: "S2-1", previousPosition: "faceup", position: "faceup",
  ...(effect ? { effect } : {}),
}) as YGODuelEvents.DuelLog & { effect?: object };
const event = (commandId: number, option: number, optionHint?: string) => ({
  roomId: "r1", commandId, effect: { desc: desc(1), hint: "Activate 1 of these effects", option: desc(option), ...(optionHint ? { optionHint } : {}) },
});

describe("readActivationOption", () => {
  it("reads a well-formed event; null without a commandId or an option description", () => {
    expect(readActivationOption(event(7, 5, "Your Level 12"))).toEqual({ commandId: 7, effect: { desc: desc(1), hint: "Activate 1 of these effects", option: desc(5), optionHint: "Your Level 12" } });
    expect(readActivationOption({ commandId: "7", effect: { option: desc(5) } })).toBeNull();
    expect(readActivationOption({ commandId: 7, effect: { option: "x" } })).toBeNull();
    expect(readActivationOption({ commandId: 7 })).toBeNull();
    expect(readActivationOption(null)).toBeNull();
  });
  it("is a room event the player dispatches", () => {
    expect(roomEventFor("duel:activation-option", event(7, 5), "r1")).toBe("activation-option");
    expect(roomEventFor("duel:activation-option", event(7, 5), "other-room")).toBeNull();
  });
});

describe("applyActivationOption: the banner and the detail move from the heading to the chosen ● line", () => {
  const pzone = { zone: "S-1", previousPosition: "faceup" };
  it("Vidolium: heading only before the option, the chosen line after", () => {
    const logs = [activateLog(3), activateLog(7, { desc: desc(1), hint: "Activate 1 of these effects" })];
    const before = activatedEffectText(VIDOLIUM, { ...pzone, ...(logs[1] as object) })!;
    expect(before).not.toContain("●");

    const updated = applyActivationOption(logs, readActivationOption(event(7, 5, "Your Level 12 \"Power Patron\" monsters gain 5000 ATK"))!)!;
    expect(logs[1]).toBe(updated);
    expect(updated.effect).toMatchObject({ option: desc(5) });
    const text = activatedEffectText(VIDOLIUM, { ...pzone, effect: updated.effect as never })!;
    expect(text).toContain("gain 5000 ATK");
    expect(text).not.toContain("from your hand or GY");
    const marked = activatedEffectRanges(VIDOLIUM, { ...pzone, effect: updated.effect as never }).map((r) => VIDOLIUM.desc.slice(r.start, r.end)).join("|");
    expect(marked).toContain("gain 5000 ATK.");
    expect(marked).not.toContain("from your hand or GY");
  });
  it("nothing for an unknown commandId, a log that has its option, or another effect's option", () => {
    const logs = [activateLog(7, { desc: desc(1), option: desc(4) }), activateLog(8, { desc: desc(2) })];
    expect(applyActivationOption(logs, { commandId: 99, effect: { option: desc(5) } })).toBeNull();
    expect(applyActivationOption(logs, { commandId: 7, effect: { option: desc(5) } })).toBeNull();
    expect(applyActivationOption(logs, { commandId: 8, effect: { desc: desc(1), option: desc(5) } })).toBeNull();
    expect(applyActivationOption(undefined, { commandId: 8, effect: { option: desc(5) } })).toBeNull();
  });
  it("the banner of that Activate gets the new text and highlight; others are untouched", () => {
    const shown = [{ commandId: 7, text: "You can activate 1 of these effects;", kind: "effect" as const, label: "", name: "V" }, { commandId: 8, text: "x", kind: "effect" as const, label: "", name: "W" }];
    const next = updateActivationBanners(shown, { commandId: 7, desc: "You can activate 1 of these effects;\n● Destroy this card", highlight: [{ start: 1, end: 5 }] });
    expect(next[0]).toMatchObject({ text: "You can activate 1 of these effects;\n● Destroy this card", highlight: [{ start: 1, end: 5 }] });
    expect(next[1]).toBe(shown[1]);
    expect(updateActivationBanners(shown, { commandId: 99, highlight: [] })).toBe(shown);
  });
});
