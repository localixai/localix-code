//! What the app's own pages share (page.rs puts it before each page's script, so the two run as
//! one): what a page posts to the app, how it builds an element and a line glyph, and the
//! system's menu. A page defines none of these again.
"use strict";

const post = (text: string) => window.ipc && window.ipc.postMessage(text);
// The namespace an SVG element is made in, for every page's glyphs and pictures.
const SVG = "http://www.w3.org/2000/svg";
// What the person did, as one JSON action ("k" and it).
const act = (action: object) => post("k" + JSON.stringify(action));

/** What an element is given: its text, its handlers (`onclick`), its style and its attributes. */
type Fields = Record<string, string | number | boolean | EventListener | null | undefined>;
/** What an element holds: nodes and words, and nothing where a part is left out. */
type Kid = Node | string | null | undefined | false;

// An element: its tag with classes (`div.card.sel`), its fields, and its children.
function el(spec: string, fields?: Fields | null, ...kids: (Kid | readonly Kid[])[]): HTMLElement {
  const [tag = "div", ...classes] = spec.split(".");
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(" ");
  for (const [name, value] of Object.entries(fields || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "text") node.textContent = String(value);
    else if (name.startsWith("on") && typeof value === "function") node.addEventListener(name.slice(2), value);
    else if (name === "style") node.style.cssText = String(value);
    else node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
}

// The element of the page with `id`, of the kind its markup gives it: the markup is the page's
// own, so one missing or of another kind is the page's mistake, said where it is first read.
function byId<T extends Element>(id: string, kind: { new (): T; prototype: T }): T {
  const node = document.getElementById(id);
  if (!(node instanceof kind)) throw new Error(`the page has no ${kind.name} #${id}`);
  return node;
}

// A line glyph: the path `d` on a grid of `grid` points, `size` points on the page when the
// sheet does not size it.
function svgPath(d: string, grid = 16, size = 0): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${grid} ${grid}`);
  svg.setAttribute("aria-hidden", "true");
  if (size) { svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size)); }
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

/** An entry of the system's menu, as a page offers it; nothing in its place is left out. */
type KitEntry =
  | { label: string; run?: () => unknown; marked?: boolean; off?: boolean; detail?: string; here?: boolean }
  | { label: string; items: KitEntry[]; marked?: boolean }
  | { line: true }
  | { head: string }
  | null | false | undefined;

/** An entry as the window draws it. */
type MenuItem =
  | { line: true }
  | { head: string }
  | { label: string; items: MenuItem[]; marked: boolean }
  | { label: string; marked: boolean; off: boolean; detail?: string; here?: true };

// A menu is the system's own (the window shows it, panel.rs): its entries, each with what it
// does, shown at a place of the page; the window hands the place of the one picked back to
// `chosen`. An entry is `{label, run}`, with `marked` checked, `off` shown and not picked,
// `detail` a second line under it, and `here` the one the menu opens over (a pop-up button's
// chosen item); a submenu is `{label, items}`, a group's heading `{head}`, a line `{line}`.
let offered: (() => unknown)[] = [];
function systemMenu(x: number, y: number, entries: readonly KitEntry[], above?: boolean) {
  offered = [];
  const items = (list: readonly KitEntry[]): MenuItem[] => list.filter((entry) => !!entry).map((entry): MenuItem => {
    if ("line" in entry) return { line: true };
    if ("head" in entry) return { head: entry.head };
    if ("items" in entry) return { label: entry.label, items: items(entry.items), marked: !!entry.marked };
    offered.push(entry.run || (() => {}));
    const item: MenuItem = { label: entry.label, marked: !!entry.marked, off: !!entry.off };
    if (entry.detail) item.detail = entry.detail;
    if (entry.here) item.here = true;
    return item;
  });
  const said = items(entries);
  post((above ? "a " : "m ") + Math.round(x) + " " + Math.round(y) + " " + JSON.stringify(said));
}
// The same menu under `anchor`, its left edge on the anchor's.
function menuUnder(anchor: Element, entries: readonly KitEntry[]) {
  const box = anchor.getBoundingClientRect();
  systemMenu(box.left, box.bottom + 4, entries);
}
// The menu of a pop-up button: opened over `anchor`, its `here` item on the anchor's own place,
// as the system's pop-up buttons open; with none marked, from the anchor's top left.
function menuOver(anchor: Element, entries: readonly KitEntry[]) {
  const box = anchor.getBoundingClientRect();
  systemMenu(box.left, box.top, entries);
}
// The menu of a button low in the page (a composer's): whole, above it, its foot 4 pt over the
// button's top and its left edge on the button's.
function menuAbove(anchor: Element, entries: readonly KitEntry[]) {
  const box = anchor.getBoundingClientRect();
  systemMenu(box.left, box.top - 4, entries, true);
}
// What an entry's `run` answers as text goes back to the window (a terminal's Copy).
window.chosen = (place) => {
  const run = offered[place];
  offered = [];
  const answer = run ? run() : undefined;
  return typeof answer === "string" ? answer : null;
};

/** The window's native channel, and what it calls on a page: the place of the menu entry picked. */
interface Window {
  ipc?: { postMessage(text: string): void };
  chosen(place: number): string | null;
}
