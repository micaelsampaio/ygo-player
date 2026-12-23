import { describe, expect, it } from "vitest";
import { playsBothSides } from "./plays-both-sides";

const field = (controlCards: boolean) => ({ settings: { controlCards } });

describe("playsBothSides", () => {
  it("solo: both fields are controlled; two players: only one is, whatever the room's options say", () => {
    expect(playsBothSides({ fields: [field(true), field(true)] })).toBe(true);
    expect(playsBothSides({ fields: [field(true), field(false)], ygo: { options: { controlOpponentCards: true } } } as never)).toBe(false);
    expect(playsBothSides({ fields: [] })).toBe(false);
    expect(playsBothSides(undefined)).toBe(false);
  });
});
