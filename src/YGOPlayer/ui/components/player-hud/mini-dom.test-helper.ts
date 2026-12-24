/**
 * A tiny DOM for page-level tests of HUD components with react-dom/client (no jsdom in this
 * package): elements, text, attributes, styles and listeners, enough for React to mount, run
 * effects and re-render. `text(node)` / `html`-ish queries read what the page shows.
 */
class MiniNode {
  childNodes: MiniNode[] = [];
  parentNode: MiniNode | null = null;
  ownerDocument: MiniDocument;
  constructor(public nodeType: number, public nodeName: string, doc?: MiniDocument) {
    this.ownerDocument = doc ?? (this as unknown as MiniDocument);
  }
  get firstChild(): MiniNode | null { return this.childNodes[0] ?? null; }
  get lastChild(): MiniNode | null { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling(): MiniNode | null {
    const p = this.parentNode; if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) + 1] ?? null;
  }
  appendChild(c: MiniNode) { c.parentNode?.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  insertBefore(c: MiniNode, ref: MiniNode | null) {
    if (!ref) return this.appendChild(c);
    c.parentNode?.removeChild(c); c.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c;
  }
  removeChild(c: MiniNode) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
  addEventListener() {}
  removeEventListener() {}
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(v: string) {
    this.childNodes.forEach((c) => { c.parentNode = null; });
    this.childNodes = [];
    if (v !== "" && v != null) this.appendChild(new MiniText(String(v), this.ownerDocument));
  }
}
class MiniText extends MiniNode {
  constructor(public nodeValue: string, doc: MiniDocument) { super(3, "#text", doc); }
  get textContent() { return this.nodeValue; }
  set textContent(v: string) { this.nodeValue = v; }
  get data() { return this.nodeValue; }
  set data(v: string) { this.nodeValue = v; }
}
class MiniElement extends MiniNode {
  focus() { this.ownerDocument.activeElement = this; }
  /** Only what the prompt dialog asks for: its first real answer that can be pressed. */
  querySelector(selector: string): MiniElement | null {
    if (selector !== "button:not(:disabled):not([data-declines])") throw new Error(`mini DOM: no querySelector for ${selector}`);
    return findAll(this, (el) => el.tagName === "button" && !el.hasAttribute("disabled") && !el.hasAttribute("data-declines"))[0] ?? null;
  }
  closest(): null { return null; }
  attributes = new Map<string, string>();
  style: Record<string, string> & { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  namespaceURI = "http://www.w3.org/1999/xhtml";
  constructor(public tagName: string, doc: MiniDocument) {
    super(1, tagName.toUpperCase(), doc);
    const style: Record<string, unknown> = {};
    style.setProperty = (k: string, v: string) => { style[k] = v; };
    style.removeProperty = (k: string) => { delete style[k]; };
    this.style = style as never;
  }
  setAttribute(k: string, v: string) { this.attributes.set(k, String(v)); }
  removeAttribute(k: string) { this.attributes.delete(k); }
  getAttribute(k: string) { return this.attributes.get(k) ?? null; }
  hasAttribute(k: string) { return this.attributes.has(k); }
  get className() { return this.getAttribute("class") ?? ""; }
  set className(v: string) { this.setAttribute("class", v); }
}
class MiniDocument extends MiniNode {
  documentElement: MiniElement;
  body: MiniElement;
  activeElement: MiniElement | null = null;
  defaultView: unknown;
  constructor() {
    super(9, "#document");
    this.documentElement = new MiniElement("html", this);
    this.body = new MiniElement("body", this);
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string) { return new MiniElement(tag, this); }
  createElementNS(_ns: string, tag: string) { return new MiniElement(tag, this); }
  createTextNode(text: string) { return new MiniText(text, this); }
  createComment(text: string) { const n = new MiniText(text, this); n.nodeType = 8; return n; }
}

export type { MiniElement };

/** Installs `document` / `window` globals; returns the container to mount into and a restore function. */
export function installMiniDom(): { container: MiniElement; restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window, HTMLIFrameElement: g.HTMLIFrameElement, requestAnimationFrame: g.requestAnimationFrame, cancelAnimationFrame: g.cancelAnimationFrame, IS_REACT_ACT_ENVIRONMENT: g.IS_REACT_ACT_ENVIRONMENT };
  const doc = new MiniDocument();
  const win = { document: doc, HTMLIFrameElement: class {}, addEventListener() {}, removeEventListener() {}, event: undefined };
  doc.defaultView = win;
  g.document = doc;
  g.window = win;
  g.HTMLIFrameElement = win.HTMLIFrameElement;
  g.requestAnimationFrame = (cb: (at: number) => void) => setTimeout(() => cb(performance.now()), 16);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
  g.IS_REACT_ACT_ENVIRONMENT = true;
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  return {
    container,
    restore: () => { Object.assign(g, saved); },
  };
}

/** Every element under `root` (depth first) that matches. */
export function findAll(root: MiniNode, match: (el: MiniElement) => boolean): MiniElement[] {
  const out: MiniElement[] = [];
  const walk = (n: MiniNode) => {
    if (n instanceof MiniElement && match(n)) out.push(n);
    n.childNodes.forEach(walk);
  };
  walk(root);
  return out;
}

/** The props React gave this element: its handlers, to call as React would. */
export function propsOf(el: MiniElement): Record<string, any> {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps"));
  return key ? (el as unknown as Record<string, Record<string, any>>)[key] : {};
}
