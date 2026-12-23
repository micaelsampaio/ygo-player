import { describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChainPromptDialog } from "./ChainPromptDialog";
import { CardThumbGroups, type ThumbView } from "./PromptDialog";
import { cardImageFallbacks } from "../../card-image-fallback";
import type { OptionRow } from "../../assist-sections";

// Ivo's "Choose 1-3 cards" (item 38): Unchained Hunger and Nibiru's Primal Being Token; the token's
// card image url 404s (tokens have no image of their own on the CDN).
const HUNGER = 1001, TOKEN = 27204312;
const DATA: Record<number, any> = {
  [HUNGER]: { name: "Unchained Hunger", type: "Effect Monster", images: { small_url: "https://cdn.test/images/cards/1001.jpg" } },
  [TOKEN]: { name: "Primal Being Token", type: "Token", typeline: ["Rock", "Token"], atk: 3000, def: 3000, images: { small_url: "https://cdn.test/images/cards/27204312.jpg" } },
};
const duel: any = { createCdnUrl: (p: string) => `https://cdn.test${p}`, ygo: { state: { getCardData: (code: number) => DATA[code] } } };

/** Every element of a rendered tree (function components with no hooks are called). */
function elements(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) { node.forEach((n) => elements(n, out)); return out; }
  if (!isValidElement(node)) return out;
  out.push(node);
  const props = node.props as { children?: ReactNode };
  if (typeof node.type === "function") elements((node.type as (p: unknown) => ReactNode)(node.props), out);
  else elements(props.children, out);
  return out;
}

const thumb = (code: number): ThumbView => ({
  key: String(code), code, name: DATA[code].name, imageUrl: DATA[code].images.small_url,
  imageFallbacks: cardImageFallbacks(duel, DATA[code]), onClick: vi.fn(),
});

describe("a token in a card choice dialog (item 38)", () => {
  it("shows the token as an image whose error leads to the token image, then a drawn tile, never a broken image", () => {
    const groups = [{ key: "field", label: "Field", location: 0x04, mine: false, items: [thumb(HUNGER), thumb(TOKEN)] }] as any;
    const html = renderToStaticMarkup(<CardThumbGroups groups={groups} />);
    expect(html).toContain('src="https://cdn.test/images/cards/27204312.jpg"');
    const imgs = elements(CardThumbGroups({ groups })).filter((e) => e.type === "img");
    expect(imgs).toHaveLength(2);
    const tokenImg = imgs.find((e) => (e.props as any).src.includes("27204312"))!;
    const img = { dataset: {} as Record<string, string>, src: (tokenImg.props as any).src, getAttribute: () => img.src } as any;
    (tokenImg.props as any).onError({ currentTarget: img });
    expect(img.src).toBe("https://cdn.test/images/token.jpg");
    (tokenImg.props as any).onError({ currentTarget: img });
    expect(img.src).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(img.src)).toContain("Primal Being Token");
    // A missing image of any other card: the card back.
    const hungerImg = imgs.find((e) => (e.props as any).src.includes("1001"))!;
    const other = { dataset: {} as Record<string, string>, src: (hungerImg.props as any).src, getAttribute: () => other.src } as any;
    (hungerImg.props as any).onError({ currentTarget: other });
    // A known card without its picture shows its name and frame, not the card back (DU-55).
    expect(decodeURIComponent(other.src)).toContain("Unchained Hunger");
  });

  it("the chain window's thumbs carry the same fallbacks", () => {
    const row: OptionRow = { key: `Activate:${TOKEN}`, label: "Primal Being Token", commandType: "Activate", data: { id: TOKEN, ctrl: 0, loc: 4, seq: 0 }, code: TOKEN, count: 1, highlight: true, tone: "quick" };
    const html = renderToStaticMarkup(<ChainPromptDialog duel={duel} title="Respond" rows={[row]} chainLength={1} respondingTo="X" busy={false} pendingKey={null} choose={vi.fn()} onHover={vi.fn()} />);
    expect(html).toContain('src="https://cdn.test/images/cards/27204312.jpg"');
  });
});
