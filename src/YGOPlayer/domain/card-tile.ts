/**
 * A card drawn from its data alone, for when its picture does not load: its frame colour, name,
 * kind and ATK/DEF as an SVG data url (it can't fail). Only for a card this viewer knows.
 */
import { HIDDEN_CARD_ID } from "ygo-core";

/** What a fallback needs to know about the card (card data, a Card, or nothing known). */
export interface CardLike {
  id?: number;
  name?: string;
  type?: string;
  typeline?: string[];
  frameType?: string;
  atk?: number | null;
  def?: number | null;
  linkval?: number | null;
}

/** A card this viewer knows: it has a name and is no hidden-information placeholder. */
export function isKnownCard(card: CardLike | null | undefined): boolean {
  return !!card?.name?.trim() && card.id !== HIDDEN_CARD_ID && card.frameType !== "unknown";
}

export function isTokenCard(card: CardLike | null | undefined): boolean {
  if (!card) return false;
  return card.frameType === "token" || /\bToken\b/.test(card.type ?? "") || (card.typeline ?? []).includes("Token");
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
const stat = (v: number | null | undefined) => (typeof v === "number" && v >= 0 ? String(v) : "?");

/** The card's name on two centred lines at most ("Primal Being Token"). */
function nameLines(name: string, fill: string): string {
  const lines: string[] = [];
  for (const w of name.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + w).length <= 18) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  const shown = lines.slice(0, 2).map((l) => (l.length > 20 ? `${l.slice(0, 19)}…` : l));
  if (lines.length > 2) shown[1] = `${shown[1].slice(0, 16)}…`;
  return shown.map((l, i) => `<text x="134" y="${shown.length === 1 ? 58 : 46 + i * 26}" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="${fill}">${escapeXml(l)}</text>`).join("");
}

const svgUrl = (body: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="268" height="391" viewBox="0 0 268 391">${body}</svg>`)}`;
const line = (y: number, size: number, text: string, fill = "#1f2430") => `<text x="134" y="${y}" text-anchor="middle" font-family="sans-serif" font-size="${size}" font-weight="700" fill="${fill}">${escapeXml(text)}</text>`;

/** A token card drawn as an SVG (a data url, so it can't fail to load), card-sized (268x391). */
export function tokenTileUrl(card: CardLike | null | undefined): string {
  return svgUrl(`<rect width="268" height="391" rx="12" fill="#8d8d8d"/><rect x="10" y="10" width="248" height="371" rx="8" fill="#c9c9c9" stroke="#5b5b5b" stroke-width="2"/>`
    + `<rect x="18" y="18" width="232" height="66" rx="4" fill="#e8e8e8"/>${nameLines((card?.name || "Token").trim(), "#1f2430")}`
    + `<rect x="30" y="96" width="208" height="186" rx="2" fill="#9aa3ad" stroke="#5b5b5b"/>`
    + `<circle cx="134" cy="189" r="54" fill="none" stroke="#e8e8e8" stroke-width="10"/>${line(204, 44, "T", "#e8e8e8")}`
    + line(316, 24, "Token")
    + line(358, 22, `ATK ${stat(card?.atk)} / DEF ${stat(card?.def)}`));
}

/** Frame colour and what the tile calls the card, by the first part of its frameType. */
const FRAMES: Record<string, { color: string; kind: string }> = {
  normal: { color: "#d8b56a", kind: "Normal Monster" },
  effect: { color: "#c4753f", kind: "Effect Monster" },
  ritual: { color: "#6f93cc", kind: "Ritual Monster" },
  fusion: { color: "#9160ad", kind: "Fusion Monster" },
  synchro: { color: "#dcdcdc", kind: "Synchro Monster" },
  xyz: { color: "#34343a", kind: "Xyz Monster" },
  link: { color: "#2a69ad", kind: "Link Monster" },
  spell: { color: "#1d9476", kind: "Spell Card" },
  trap: { color: "#b04a86", kind: "Trap Card" },
};
const PENDULUM_COLOR = "#1d9476";

/** Any other known card drawn the same way: its frame colour, name, kind and ATK/DEF. */
export function cardTileUrl(card: CardLike): string {
  const [base, extra] = (card.frameType ?? "").split("_");
  const typed = Object.keys(FRAMES).find((key) => new RegExp(`\\b${key}\\b`, "i").test(card.type ?? ""));
  const key = base in FRAMES ? base : typed ?? "effect";
  const frame = FRAMES[key];
  const pendulum = extra === "pendulum" || /\bPendulum\b/.test(card.type ?? "");
  const isMonster = key !== "spell" && key !== "trap";
  const stats = !isMonster ? "" : `ATK ${stat(card.atk)} / ${key === "link" ? `LINK-${stat(card.linkval)}` : `DEF ${stat(card.def)}`}`;
  return svgUrl(`<rect width="268" height="391" rx="12" fill="#23262e"/><rect x="8" y="8" width="252" height="375" rx="8" fill="${frame.color}"/>`
    + (pendulum ? `<path d="M8 240h252v135a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8z" fill="${PENDULUM_COLOR}"/>` : "")
    + `<rect x="18" y="18" width="232" height="66" rx="4" fill="#f3efe4"/>${nameLines((card.name ?? "").trim(), "#1f2430")}`
    + `<rect x="30" y="96" width="208" height="186" rx="2" fill="#2f3542" stroke="#1f2430" stroke-width="2"/>`
    + line(196, 18, "No picture", "#aeb6c4")
    + `<rect x="18" y="294" width="232" height="78" rx="4" fill="#f3efe4"/>`
    + line(stats ? 325 : 341, 20, pendulum ? `Pendulum ${frame.kind.replace(/^(Normal|Effect) /, "")}` : frame.kind)
    + (stats ? line(356, 20, stats) : ""));
}

/** The tile the board draws a card's own picture with when it does not load; null for a card nobody may name. */
export function boardTileUrl(card: CardLike | null | undefined): string | null {
  if (!card || !isKnownCard(card)) return null;
  return isTokenCard(card) ? tokenTileUrl(card) : cardTileUrl(card);
}
