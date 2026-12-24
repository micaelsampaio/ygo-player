/** A card to read inside the question: its name and the text of its effect. */
export interface ReadableCard {
  name: string;
  text: string;
}

/**
 * The texts a response needs, inside the question itself (on a phone the dialog covers the board
 * and the card details): the effect being answered, and the card picked to answer it. One at a
 * time, chosen by its name; the box scrolls.
 */
export function CardTexts({ theirs, mine, reading, onRead }: {
  theirs: ReadableCard | null;
  mine: ReadableCard | null;
  reading: "theirs" | "mine";
  onRead: (which: "theirs" | "mine") => void;
}) {
  const shown = (reading === "mine" ? mine : theirs) ?? theirs ?? mine;
  if (!shown) return null;
  const tab = (card: ReadableCard, which: "theirs" | "mine") => (
    <button
      type="button"
      className={`ygo-md-card-text-tab${card === shown ? " is-shown" : ""}`}
      aria-pressed={card === shown}
      // A mouse click leaves the focus where it was: Space stays Don't respond.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onRead(which)}
    >
      {card.name}
    </button>
  );
  return (
    <div className="ygo-md-card-text">
      <div className="ygo-md-card-text-tabs" role="group" aria-label="Card text">
        {theirs && tab(theirs, "theirs")}
        {mine && tab(mine, "mine")}
      </div>
      <div className="ygo-md-card-text-body" tabIndex={0} role="region" aria-label={`${shown.name}: card text`}>{shown.text}</div>
    </div>
  );
}
