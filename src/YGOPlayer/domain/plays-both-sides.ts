/**
 * Solo play: this client moves the cards of both sides. Not options.controlOpponentCards alone:
 * the server sets it for every room, two players' ones included; the fields say who controls what
 * (game/create-fields.ts).
 */
export function playsBothSides(duel: { fields?: ReadonlyArray<{ settings?: { controlCards?: boolean } }> } | null | undefined): boolean {
  const fields = duel?.fields ?? [];
  return fields.length > 1 && fields.every((field) => !!field.settings?.controlCards);
}
