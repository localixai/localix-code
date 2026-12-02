//! The Store in the window. The app tells the page what there is (S and a name: begun, found,
//! shown, row, sources, said), and what the person does is posted back as one JSON
//! action ("k" and it). Each thing told is one event of what changed: a card is set right where
//! it lies, and a list is read again only when its listings changed. Everything a listing says
//! came from whoever published it: it is set as text, never parsed as markup, and an address is
//! opened by the app, never by the page. This part holds the places and their lists;
//! `page_one.ts` the sources, the listing opened, what the app tells, and the keys.

/** What a listing is (catalog/kind.rs `What::name`). */
type Kind = "plugin" | "skill" | "server";
/** A place of the Store: Discover, a kind's shelf, or one of the person's library. */
type Place = "discover" | Kind | "installed" | "updates" | "sources";
/** What a source holds, as the page groups the sources by it (sourced.rs). */
type Holds = "Plugins" | "Skills" | "MCP servers";

/** A listing as a card of the page (kind.rs `Store::row`). */
interface Card {
  id: string;
  what: Kind;
  name: string;
  title: string;
  author: string;
  summary: string;
  category: string;
  /** 3 and more: kept by its vendor; 2: the community's; 1: an open registry's. */
  trust: number;
  from: string;
  has: boolean;
  update: boolean;
  busy: boolean;
}
/** Where the Store stands with one listing now (kind.rs `tell_row`). */
type Stand = Pick<Card, "id" | "has" | "update" | "busy">;
/** A page of listings found for one ask (person.rs), with what the list narrows to by. */
interface Found {
  seq: number;
  offset: number;
  total: number;
  listings: Card[];
  facets: [string, number][] | null;
}
/** One source the Store reads (sourced.rs `Store::sources`). */
interface SourceRow {
  id: string;
  title: string;
  repo: string;
  holds: Holds;
  trust: number;
  stock: boolean;
  listings: number;
  /** Seconds since it was read; none: never read. */
  ago: number | null;
  problem: string | null;
}
/** A list within a place: a source's or a category's. */
interface Within {
  title: string;
  note?: string;
  source?: string;
  category?: string;
}
/** What narrows a place's list: a category and a source. */
interface Narrowed {
  category: string | null;
  source: string | null;
}
/** What the page asks the Store's search for (person.rs). */
interface Wanted {
  text: string;
  show: "all" | Place;
  source?: string | null;
  category?: string | null;
}
/** Discover's few of each kind, and of everything (for its categories). */
type Shelves = Record<Kind | "all", Found>;

/** The Store's cards (`store.bundle.js`, run before this script). */
interface StoreCards {
  mount(node: Element, listings: readonly Card[], mixed: boolean, selected: string | null,
    initials: (title: string) => string, hue: (key: string) => number): void;
  append(node: Element, listings: readonly Card[]): void;
  select(node: Element, id: string | null): void;
  patch(node: Element, change: Stand): void;
  clear(container: ParentNode): void;
}

const field = byId("q", HTMLInputElement);
const listBox = byId("list", HTMLDivElement);
const kindsRow = byId("kinds", HTMLDivElement);
const libNav = byId("lib", HTMLElement);
// Line glyphs on the 16-point grid.
const G = {
  discover: "M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM10.3 5.7 9 9 5.7 10.3 7 7z",
  plugin: "M6 2.5v3M10 2.5v3M4.5 5.5h7v2a3.5 3.5 0 0 1-7 0zM8 11v2.5",
  skill: "M8 2.5l1.3 3.2 3.2 1.3-3.2 1.3L8 11.5 6.7 8.3 3.5 7l3.2-1.3zM12.5 11v2.5M11.25 12.25h2.5",
  server: "M3 3.5h10V7H3zM3 9h10v3.5H3zM5.3 5.25h.01M5.3 10.75h.01",
  installed: "M8 2.5 13 5v6l-5 2.5L3 11V5zM3 5l5 2.5L13 5M8 7.5v6",
  updates: "M12.6 6.2A5 5 0 1 0 13 8M12.8 3v3.3H9.5",
  sources: "M8 2.5v7M5 7l3 3 3-3M3 11v2h10v-2",
  down: "M4.5 6.5 8 10l3.5-3.5",
  dots: "M4 8h.01M8 8h.01M12 8h.01",
  back: "M9.8 3.5 5.3 8l4.5 4.5",
  check: "M3.5 8.5l3 3 6-7",
  sure: "M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM5.6 8.2l1.7 1.7 3.1-3.6",
};
const KINDS: readonly Kind[] = ["plugin", "skill", "server"];
const NAMES: Record<Place, string> = { discover: "Discover", plugin: "Plugins", skill: "Skills", server: "MCP Servers", installed: "Installed", updates: "Updates", sources: "Sources" };
const LIBRARY: readonly Place[] = ["installed", "updates", "sources"];
const KINDLY: Record<Kind, string> = { plugin: "plugins", skill: "skills", server: "MCP servers" };
// The agents' marks, as the window gives them to its pages: SVG by the agent's id, in the
// text's colour. An agent without one shows no mark.
const MARKS: Partial<Record<string, string>> = JSON.parse(byId("marks", HTMLScriptElement).textContent);
function mark(agent: string) {
  const holder = el("span.mk", { "aria-hidden": "true" });
  const svg = new DOMParser().parseFromString(MARKS[agent] || "", "image/svg+xml").documentElement;
  if (svg.nodeName === "svg") holder.append(document.importNode(svg, true));
  return holder;
}
const WHAT: Record<Kind, string> = { plugin: "Plugin", skill: "Skill", server: "MCP Server" };
const HOLDS: Partial<Record<Place, Holds>> = { plugin: "Plugins", skill: "Skills", server: "MCP servers" };
// One line of what each place is, under its name.
const NOTES: Partial<Record<Place, string>> = {
  plugin: "Skills, commands, hooks and servers in one package that an agent's own program installs.",
  skill: "Instructions an agent reads when they apply. A skill runs nothing by itself.",
  server: "Tools an agent calls: a program it starts on this Mac, or an address it reaches.",
  installed: "What the Store put into your agents.",
  updates: "What is listed newer than what you have.",
  sources: "Where the Store finds what it offers.",
};
const TRUST: Partial<Record<number, string>> = { 3: "Official", 2: "Community", 1: "Open registry" };
const PAGE = 60, SOME = 6;
const asks = new Map<number, (found: Found) => void>(), filters = new Map<string, Narrowed>();
let moved = false, lastSaid = "", saidFor = 0;
let at: Place = "discover", within: Within | null = null, counts: Partial<Record<string, number>> = {}, rows: Card[] = [], total = 0, facets: [string, number][] = [], seq = 0, turn = 0;
let drawn = false, stale = false, again: (() => void) | null = null, sources: SourceRow[] = [], removed = 0, busy = false;
let picked: string | null = null, opened: string | null = null, one: Shown | null = null, got = false, waiting = false;

// A line glyph on the 16-point grid, sized by the sheet.
const glyph = (d: string) => svgPath(d);
const many = (n: number | null | undefined) => Number(n || 0).toLocaleString("en-US");
const typed = () => field.value.trim();
// What narrows the list shown: a category and a source, kept for each place.
function filter(): Narrowed {
  const key = within ? "in:" + within.title : at;
  const kept = filters.get(key);
  if (kept) return kept;
  const made = { category: null, source: null };
  filters.set(key, made);
  return made;
}
// The two letters a listing is drawn as: the first of its first two words.
function letters(title: string) {
  const words = String(title).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const [first, second] = words;
  const two = first !== undefined && second !== undefined ? first.charAt(0) + second.charAt(0) : (first || "?").slice(0, 2);
  return two.toUpperCase();
}
// A listing's tile: its letters in a hue that comes from its id, so the same listing is the
// same colour everywhere. The yellow-green arc is skipped: at a tile's darkness it is olive.
function hue(id: string) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < id.length; at += 1) hash = Math.imul(hash ^ id.charCodeAt(at), 0x01000193);
  const turn = Math.floor((((hash >>> 0) % 360) * 300) / 360);
  return turn < 55 ? turn : turn + 60;
}
function tile(listing: { title: string; what: Kind; id: string }) {
  const made = el("span.tile", { text: letters(listing.title), "aria-hidden": "true" });
  made.style.setProperty("--hue", String(hue(listing.what + "/" + listing.id)));
  return made;
}
function sure(trust: number) {
  return trust >= 3 ? el("span.sure", { title: "Kept by its vendor", role: "img", "aria-label": "Official" }, glyph(G.sure)) : null;
}
// How long ago, in words: `ago` in seconds.
function ago(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "not read yet";
  if (seconds < 90) return "read just now";
  if (seconds < 3600) return "read " + Math.round(seconds / 60) + " min ago";
  if (seconds < 172800) return "read " + Math.round(seconds / 3600) + " hr ago";
  return "read " + Math.round(seconds / 86400) + " days ago";
}

// A button that opens a menu, as a tab's or a field's neighbour.
function menuButton(spec: string, words: string | null, label: string, entries: () => readonly KitEntry[]) {
  const button = el(spec, { "aria-haspopup": "menu", "aria-label": label, title: words ? null : label,
    onclick: (event) => { event.stopPropagation(); menuUnder(button, entries()); } },
    words ? el("span", { text: words }) : null, glyph(words ? G.down : G.dots));
  return button;
}

function drawNav() {
  const tab = (id: Place) => el("button.tab", { role: "tab", "aria-selected": String(at === id && !within && !typed()), onclick: () => go(id) },
    glyph(G[id]), el("span", { text: NAMES[id] }));
  kindsRow.replaceChildren(tab("discover"), ...KINDS.map(tab));
  rowInView(kindsRow, kindsRow.querySelector('[aria-selected="true"]'));
  rowEdges(kindsRow);
  libNav.replaceChildren(...LIBRARY.map((id) => el("button.nav", { "aria-current": at === id && !within && !typed() ? "page" : null, title: NAMES[id], "aria-label": NAMES[id], onclick: () => go(id) },
    glyph(G[id]), el("span", { text: NAMES[id] }), id === "updates" && counts.updates ? el("span.n", { text: many(counts.updates) }) : null)));
}
// Another place of the Store is shown; `inside`, a list within it (a source's, a category's).
function go(id: Place, inside?: Within) {
  at = id;
  within = inside || null;
  field.value = "";
  if (one) { opened = one = null; drawOne(); }
  drawNav();
  load();
}
// Listings asked of the app: `then` hears the answer to this ask.
function ask(params: Wanted & { offset: number; limit: number }, then: (found: Found) => void) {
  seq += 1;
  asks.set(seq, then);
  act({ do: "search", seq, ...params });
}
// What is asked for the place shown.
function wanted(): Wanted {
  const text = field.value, f = filter();
  if (typed()) return { text, show: "all" };
  if (within) return { text: "", show: "all", source: within.source, category: within.category || f.category };
  if (at === "installed" || at === "updates") return { text: "", show: at };
  return { text: "", show: at, category: f.category, source: f.source };
}
// Whether every shelf of Discover has come.
const whole = (parts: Partial<Shelves>): parts is Shelves => !!parts.all && KINDS.every((kind) => parts[kind]);
// What is shown is read anew: a few of each kind under Discover, the sources, else the
// listings of the place, a page of them at a time. An answer to an older turn is passed over.
function load(keep?: boolean) {
  turn += 1;
  const mine = turn;
  if (typed() || within) return more(0, keep);
  if (at === "sources") { act({ do: "sources" }); return drawSources(keep); }
  if (at !== "discover") return more(0, keep);
  const parts: Partial<Shelves> = {};
  const done = () => { if (mine === turn && whole(parts)) drawSome(parts, keep); };
  for (const kind of KINDS) ask({ text: "", show: kind, offset: 0, limit: SOME }, (found) => { parts[kind] = found; done(); });
  ask({ text: "", show: "all", offset: 0, limit: 1 }, (found) => { parts.all = found; done(); });
}
function more(offset: number, keep?: boolean) {
  const mine = turn;
  waiting = true;
  ask({ ...wanted(), offset, limit: PAGE }, (found) => {
    if (mine !== turn) return;
    waiting = false;
    total = found.total;
    if (offset) {
      rows = rows.concat(found.listings);
      const grid = listBox.querySelector(".grid");
      if (grid) window.storeCards.append(grid, found.listings);
      return;
    }
    rows = found.listings;
    if (found.facets) facets = found.facets.filter((facet) => facet[1] > 0);
    drawFound(keep);
  });
}
function head(name: string, note?: string | null, ...acts: (HTMLElement | null)[]) {
  return el("div.head", null, el("div.w", null, el("h2", { text: name }), note ? el("p", { text: note }) : null),
    acts.some(Boolean) ? el("div.do", null, ...acts) : null);
}
function grid(name: string, listings: readonly Card[]) {
  const node = el("div.grid", { role: "listbox", "aria-label": name });
  const mixed = !!typed() || !!within || at === "installed" || at === "updates";
  window.storeCards.mount(node, listings, mixed, picked, letters, hue);
  return node;
}
function put(nodes: readonly (HTMLElement | null)[], keep: boolean | undefined, redo: () => void) {
  back();
  drawn = true;
  again = redo;
  const top = listBox.scrollTop;
  window.storeCards.clear(listBox);
  listBox.replaceChildren(...nodes.filter((node) => node !== null));
  listBox.scrollTop = keep ? top : 0;
}
// What waits to be updated, said at the head of Discover and of Updates.
function waits() {
  if (!counts.updates) return null;
  const words = counts.updates === 1 ? "1 update is ready" : many(counts.updates) + " updates are ready";
  return el("div.note-row", null, el("span", { text: words }),
    at !== "updates" ? el("button.btn.plain", { text: "See Updates", onclick: () => go("updates") }) : null,
    el("button.btn", { text: "Update All", onclick: () => act({ do: "update-all" }) }));
}
function drawSome(parts: Shelves, keep?: boolean) {
  rows = KINDS.flatMap((kind) => parts[kind].listings);
  total = rows.length;
  const shelves = KINDS.filter((kind) => parts[kind].listings.length).flatMap((kind) => [
    el("div.sub", null, el("h3", { text: NAMES[kind] }), el("span.n", { "data-count": kind, text: many(Math.max(parts[kind].total, counts[kind] || 0)) }), el("span.gap"),
      el("button.btn.plain", { text: "See All", "aria-label": "See All " + NAMES[kind], onclick: () => go(kind) })),
    grid(NAMES[kind], parts[kind].listings),
  ]);
  if (shelves[0]) shelves[0].style.marginTop = "0";
  const kinds = (parts.all.facets || []).filter((facet) => facet[1] > 0);
  const byKind = kinds.length > 1 ? [el("div.sub", null, el("h3", { text: "Categories" })),
    el("div.kinds", null, ...kinds.map(([name, count]) => el("button.kind", { onclick: () => go("discover", { title: name, category: name }) },
      el("span", { text: name }), el("span.n", { text: many(count) }))))] : [];
  const nodes = [waits(), ...shelves, ...byKind];
  put(nodes.some(Boolean) ? nodes : [el("div.empty", { text: busy ? "Reading the sources…" : "No listings yet" })], keep, () => drawSome(parts, true));
}
// A shelf's categories as tabs, the busiest first, in a row that scrolls sideways when they do
// not fit; and its sources, a menu at the row's end.
function narrowing() {
  const f = filter();
  const set = (name: keyof Narrowed, value: string | null) => { f[name] = value; load(); };
  const cats = within && within.category ? [] : facets;
  const from = within || typed() ? [] : sources.filter((source) => source.holds === HOLDS[at]);
  const chosen = from.find((source) => source.id === f.source);
  if (cats.length < 2 && from.length < 2) return null;
  const tab = (name: string | null, count: number, on: boolean) => el("button.tab", { role: "tab", "aria-selected": String(on), onclick: () => set("category", name) },
    el("span", { text: name || "All" }), count ? el("span.n", { text: many(count) }) : null);
  const was = document.querySelector(".cats .row");
  const row = el("div.row", { role: "tablist", "aria-label": "Categories" },
    ...(cats.length > 1 ? [tab(null, 0, !f.category), ...cats.map(([name, count]) => tab(name, count, name === f.category))] : []));
  return el("div.tabs.cats", null, across(row, '[aria-selected="true"]', was ? was.scrollLeft : 0),
    from.length > 1 ? el("div.end", null, menuButton("button.tab.pick", chosen ? chosen.title : "Source", chosen ? "Source: " + chosen.title : "Source", () => [
      { label: "Any Source", marked: !chosen, run: () => set("source", null) }, { line: true },
      ...from.map((source) => ({ label: source.title + " (" + many(source.listings) + ")", marked: source === chosen, run: () => set("source", source.id) }))])) : null);
}
function drawFound(keep?: boolean) {
  const text = typed(), f = filter();
  const name = text ? "Results for “" + text + "”" : within ? within.title : NAMES[at];
  const note = text ? many(total) + (total === 1 ? " listing" : " listings") : within ? within.note : NOTES[at];
  const none = text ? "No listing matches" : f.category || f.source ? "Nothing here matches"
    : at === "installed" ? "What you install from the Store is listed here"
    : at === "updates" ? "Everything installed is up to date" : busy ? "Reading the sources…" : "No listings yet";
  put([head(name, note), at === "updates" && !text && !within ? waits() : null, text ? null : narrowing(),
    rows.length ? grid(name, rows) : el("div.empty", { text: none })], keep, () => drawFound(true));
}
