//! The Store's page, its second part (after `page.ts`): the sources' place; the listing opened
//! in the shelf's place, with its one action and what is known of it; the Store's line; what the
//! app tells the page; and the keys that walk the cards.

/** An agent the Store can put a listing into, and where it stands with it (work.rs). */
interface Agent {
  id: string;
  name: string;
  present: boolean;
  takes: boolean;
  /** What of the listing the agent holds; none: it holds none. */
  has: string | null;
  update: boolean;
  /** What is being done for it now, in words. */
  busy: string | null;
  /** How the last work for it ended, in words. */
  said: string | null;
}
/** A listing opened, as the Store tells it (work.rs `Store::shown`). */
interface Shown {
  listing: {
    id: string;
    what: Kind;
    name: string;
    title: string;
    author: string;
    summary: string;
    homepage: string;
    version: string;
    category: string;
    trust: number;
    origin: string;
  };
  source: string;
  also: string[];
  runs_code: boolean;
  agents: Agent[];
  more: Card[];
}
/** Where the Store is (kind.rs `Store::begun`): its counts and its line. */
interface Begun {
  counts: Partial<Record<string, number>>;
  said: string;
  busy: boolean;
  /** How far a read of the sources is: the place of how many. */
  at: [number, number] | null;
  fresh: boolean;
}
/** What the app tells the page, by the name it tells it with (catalog/page.rs `frame`). */
interface Told {
  begun: Begun;
  found: Found;
  shown: Shown;
  row: Stand;
  sources: { sources: SourceRow[]; removed: number };
  said: { said: string; busy: boolean };
}

/** What the window calls on the Store's page, and the cards' script it runs before this one. */
interface Window {
  S<N extends keyof Told>(name: N, data: Told[N]): void;
  storeCards: StoreCards;
}

const pageBox = byId("page", HTMLDivElement);
const shutButton = byId("shut", HTMLButtonElement);
const oneSection = byId("one", HTMLElement);
const oneBody = byId("one-body", HTMLDivElement);
const saidLine = byId("said", HTMLDivElement);
const progress = byId("prog", HTMLSpanElement);

// The sources the Store reads, grouped by what they hold, each with its own menu.
function drawSources(keep?: boolean) {
  rows = [];
  total = 0;
  const row = (source: SourceRow) => {
    const show = () => go("sources", { title: source.title, note: source.repo, source: source.id });
    return el("div.src", { "data-id": source.id, role: "button", tabindex: "0", "aria-label": "Show what " + source.title + " lists", onclick: show,
      onkeydown: (event) => { if (event instanceof KeyboardEvent && event.key === "Enter" && event.target === event.currentTarget) show(); } },
      el("span.tile", { "aria-hidden": "true" }, glyph(G.sources)),
      el("div.w", null,
        el("div.t", null, el("span", { text: source.title }), el("span.n", { text: TRUST[source.trust] || "" })),
        el("div.s", { text: [many(source.listings) + (source.listings === 1 ? " listing" : " listings"), ago(source.ago), source.repo].join(" · ") }),
        source.problem ? el("div.p", { text: "Could not be read: " + source.problem, title: source.problem }) : null),
      menuButton("button.btn.plain.ico", null, source.title + " Actions", () => [
        { label: "Update Now", run: () => act({ do: "source-read", id: source.id }) }, { line: true },
        { label: "Remove…", run: () => act({ do: "source-remove", id: source.id }) }]));
  };
  const groups = Object.values(HOLDS).filter((holds) => sources.some((source) => source.holds === holds)).flatMap((holds) => [
    el("div.label", { text: holds }), ...sources.filter((source) => source.holds === holds).map(row)]);
  put([head(NAMES.sources, NOTES.sources,
      removed ? el("button.btn.plain", { text: "Restore Defaults", onclick: () => act({ do: "sources-restore" }) }) : null,
      el("button.btn.plain.ico", { title: "Update All Sources Now", "aria-label": "Update All Sources Now", onclick: () => act({ do: "refresh" }) }, glyph(G.updates)),
      el("button.btn", { text: "Add Source…", "aria-haspopup": "dialog", onclick: () => act({ do: "source-add" }) })),
    ...(groups.length ? groups : [el("div.empty", { text: "No sources" })])], keep, () => drawSources(true));
}
// The card the keys are at.
function pick(id: string | null) {
  picked = id;
  for (const node of document.querySelectorAll("#list .grid, #one .grid")) window.storeCards.select(node, id);
  [...listBox.querySelectorAll(".card")].find((item) => item instanceof HTMLElement && item.dataset.id === id)?.scrollIntoView({ block: "nearest" });
}
// A listing's own view, in the shelf's place; `get` when it was opened to be installed.
function openListing(id: string, get?: boolean) {
  pick(id);
  opened = id;
  moved = true;
  got = !!get;
  act({ do: "show", id });
}
function shut() {
  opened = one = null;
  drawOne();
  listBox.focus();
  if (stale) load(true);
  stale = false;
}
// The way back, in the bar: from a listing to where it was opened, from a narrowed shelf to
// the shelf. It is off where there is nowhere to go back to.
function back() {
  const to = one ? (typed() ? "Results" : within ? within.title : NAMES[at]) : within && !typed() ? NAMES[at] : null;
  shutButton.disabled = !to;
  shutButton.title = to ? "Back to " + to : "Back";
  shutButton.setAttribute("aria-label", shutButton.title);
}
function drawOne() {
  oneSection.hidden = !one;
  listBox.hidden = !!one;
  back();
  window.storeCards.clear(oneBody);
  if (!one) oneBody.replaceChildren();
  if (!one) return;
  const l = one.listing;
  const meta = [l.author, WHAT[l.what], l.category].filter(Boolean).join(" · ");
  // Its one action, under its name: Install (into the one agent that takes it, or the agent
  // picked from the menu), Update where a newer one waits; once it is held, in whom, and a
  // menu of the rest (another agent, an update, a removal). Never a row for each agent.
  const noun = KINDLY[l.what];
  const usable = one.agents.filter((agent) => agent.takes && agent.present);
  const held = usable.filter((agent) => agent.has !== null), free = usable.filter((agent) => agent.has === null);
  const stale = held.filter((agent) => agent.update), working = one.agents.find((agent) => agent.busy);
  const run = (what: "plan" | "remove", agent: Agent) => act({ do: what, id: l.id, agent: agent.id });
  const marks = (agents: Agent[], words: string) => el("span.in", { role: "img", "aria-label": words + " " + agents.map((agent) => agent.name).join(", "), title: words + " " + agents.map((agent) => agent.name).join(", ") },
    ...agents.map((agent) => mark(agent.id)));
  // The primary button: straight to the one agent it can mean, else a menu of them.
  const primary = (words: string, what: "plan", agents: Agent[]) => {
    const [only] = agents;
    return only && agents.length === 1
      ? el("button.btn.go", { text: words + (usable.length > 1 || what === "plan" && !held.length ? " in " + only.name : ""), onclick: () => run(what, only) })
      : (menuButton("button.btn.go", words, words + " " + l.title, () => agents.map((agent) => ({ label: agent.name, run: () => run(what, agent) }))));
  };
  const rest = (): KitEntry[] => [
    ...free.map((agent) => ({ label: "Install in " + agent.name, run: () => run("plan", agent) })),
    ...(stale.length > 1 ? stale.map((agent) => ({ label: "Update in " + agent.name, run: () => run("plan", agent) })) : []),
    free.length || stale.length > 1 ? null : undefined,
    ...held.map((agent) => ({ label: held.length > 1 ? "Remove from " + agent.name : "Remove", run: () => run("remove", agent) })),
  ].filter((entry) => entry !== undefined);
  const action = el("div.act", null, ...(working
    ? [el("span.doing", { role: "progressbar", "aria-label": working.busy }, el("i")), el("span.at", { text: working.busy })]
    : !usable.length ? [el("span.at", { text: "No agent on this Mac takes " + noun })]
    : !held.length ? [primary("Install", "plan", free), free.length > 1 ? marks(free, "Installs in") : null]
    : [stale.length ? primary("Update", "plan", stale) : null,
      el("span.at", null, glyph(G.check), el("span", { text: "Installed" })), marks(held, "Installed in"),
      menuButton("button.btn.plain.ico", "", l.title + " Options", rest)]).filter(Boolean));
  const said = one.agents.filter((agent) => agent.said && !agent.busy).map((agent) => el("p.said", { text: agent.name + ": " + agent.said }));
  const link = (words: string, url: string) => {
    const browse = () => act({ do: "browse", url });
    return el("a", { text: words, role: "link", tabindex: "0", onclick: browse, onkeydown: (event) => { if (event instanceof KeyboardEvent && event.key === "Enter") browse(); } });
  };
  const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const fact = (name: string, value: string | Node) => value ? el("div.fact", null, el("dt", { text: name }), el("dd", { title: typeof value === "string" ? value : null }, value)) : null;
  const repo = l.origin && l.origin.startsWith("github.com/") ? (l.origin.split(/[@#]/)[0] ?? "") : "";
  const facts = across(el("dl.facts", { "aria-label": "Information" },
    fact("Kind", WHAT[l.what]),
    fact("Category", l.category),
    fact("Version", l.version),
    fact("Publisher", l.author),
    fact("Source", [one.source, TRUST[l.trust]].filter(Boolean).join(" · ")),
    fact("Also In", one.also && one.also.length ? one.also.join(", ") : ""),
    fact("Runs Code", one.runs_code ? "Yes, on This Mac" : "No"),
    repo ? fact("Repository", link(repo.slice(11), "https://" + repo)) : null,
    l.homepage && !(repo && short(l.homepage).startsWith(repo)) ? fact("Website", link(short(l.homepage), l.homepage)) : null));
  const like = (one.more || []).filter((other) => other.id !== l.id);
  oneBody.replaceChildren(...[
    el("div.top", null,
      tile(l),
      el("div.w", null, el("div.name", null, el("h1", { text: l.title }), sure(l.trust)), el("div.meta", { text: meta }), action)),
    el("p.sum", { text: l.summary || "Its publisher says nothing of it." }),
    ...said,
    facts,
    like.length ? el("div.like", null,
      el("div.sub", null, el("h3", { text: "More in " + (l.category || NAMES[l.what]) })),
      grid("More in " + (l.category || NAMES[l.what]), like)) : null,
  ].filter((node) => node !== null));
  oneBody.scrollTop = moved ? 0 : oneBody.scrollTop;
  moved = false;
  const first = got && oneBody.querySelector(".act button");
  got = false;
  if (first instanceof HTMLElement) first.focus();
}
// The Store's line, and how far a read of the sources is: `place` of how many.
function say(words: string, running: boolean, place?: [number, number] | null) {
  busy = !!running;
  // Only what was not said yet is shown, and it leaves after a while.
  const news = !busy && !!words && words !== lastSaid;
  if (!busy) lastSaid = words;
  if (news || busy || !words) {
    clearTimeout(saidFor);
    saidLine.textContent = news ? words : "";
    saidLine.hidden = !news;
    if (news) saidFor = setTimeout(() => { saidLine.hidden = true; }, 8000);
  }
  const part = !busy ? 1 : place ? (place[0] + 0.5) / place[1] : 0.06;
  progress.toggleAttribute("data-on", busy);
  progress.title = busy ? words : "";
  progress.setAttribute("aria-valuenow", String(Math.round(part * 100)));
  progress.setAttribute("aria-valuetext", words);
  progress.querySelector(".v")?.setAttribute("stroke-dasharray", Math.round(part * 100) + " 100");
}

// What the app tells the page.
const TOLD: { [N in keyof Told]: (data: Told[N]) => void } = {
  begun(state) {
    counts = state.counts;
    drawNav();
    say(state.said, state.busy, state.at);
    for (const n of document.querySelectorAll("[data-count]")) if (n instanceof HTMLElement) n.textContent = many((n.dataset.count && counts[n.dataset.count]) || 0);
    if (!drawn) act({ do: "sources" });
    // What changed is read again, unless the person is far down a list or in a listing.
    if (one) stale = stale || state.fresh;
    else if (!drawn || (state.fresh && rows.length <= PAGE)) load(drawn);
  },
  found(found) {
    const then = asks.get(found.seq);
    asks.delete(found.seq);
    if (then) then(found);
  },
  shown(shown) {
    if (shown.listing.id !== opened) return;
    one = shown;
    drawOne();
  },
  // One listing stands otherwise: its card is set right where it lies.
  row(now) {
    const listing = rows.find((row) => row.id === now.id) || (one && (one.more || []).find((row) => row.id === now.id));
    for (const node of document.querySelectorAll("#list .grid, #one .grid")) window.storeCards.patch(node, now);
    if (listing) Object.assign(listing, now);
    // What is installed, or waits to be updated, is another list once the work is done.
    if (!now.busy && (at === "installed" || at === "updates") && !typed() && !within) {
      if (one) stale = true; else load(true);
    }
  },
  sources(told) {
    const first = !sources.length;
    sources = told.sources;
    removed = told.removed;
    if (one || typed()) return;
    if (at === "sources" && !within) drawSources(true);
    else if (first && again && KINDS.some((kind) => kind === at)) again();
  },
  said(words) { say(words.said, words.busy); },
};
window.S = (name, data) => { if (TOLD[name]) TOLD[name](data); };

// The card a click inside `event`'s target falls on, and whether it was its Get button.
function clicked(event: Event) {
  const target = event.target instanceof Element ? event.target : null;
  const item = target?.closest(".card");
  if (item instanceof HTMLElement && item.dataset.id !== undefined) openListing(item.dataset.id, !!target?.closest("[data-get]"));
}
let typing = 0;
field.addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(() => { if (one) shut(); drawNav(); load(); }, 90);
});
field.addEventListener("keydown", (event) => {
  const first = rows[0];
  if (event.key === "ArrowDown" && first && !one) { event.preventDefault(); listBox.focus(); pick(picked && rows.some((listing) => listing.id === picked) ? picked : first.id); }
  if (event.key === "Escape" && field.value) { field.value = ""; drawNav(); load(); }
});
listBox.addEventListener("click", clicked);
// The keys walk the cards as they lie: across a row, and a row up or down.
listBox.addEventListener("keydown", (event) => {
  if (event.target !== listBox) return;
  const cards = [...listBox.querySelectorAll(".card")].filter((item) => item instanceof HTMLElement);
  const here = cards.findIndex((item) => item.dataset.id === picked), current = cards[here];
  if (event.key === "Enter" && here >= 0 && picked !== null) { event.preventDefault(); openListing(picked); return; }
  const across = cards.filter((item) => current !== undefined && item.parentNode === current.parentNode && item.offsetTop === current.offsetTop).length || 1;
  const to = event.key === "ArrowRight" ? here + 1 : event.key === "ArrowLeft" ? here - 1
    : event.key === "ArrowDown" ? (here < 0 ? 0 : here + across) : event.key === "ArrowUp" ? here - across
    : event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1 : null;
  if (to === null || !cards.length) return;
  event.preventDefault();
  if (to < 0) { field.focus(); return; }
  const card = cards[Math.min(to, cards.length - 1)];
  if (card?.dataset.id !== undefined) pick(card.dataset.id);
});
// More of what was found as the list nears its end.
listBox.addEventListener("scroll", () => {
  const list = listBox;
  const listed = typed() || within || (at !== "discover" && at !== "sources");
  if (listed && !waiting && rows.length < total && list.scrollTop + list.clientHeight > list.scrollHeight - 320) more(rows.length);
});
shutButton.addEventListener("click", () => { if (one) shut(); else if (within) go(at); });
oneBody.addEventListener("click", clicked);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && one && document.activeElement !== field) { event.preventDefault(); shut(); return; }
  if (event.key === "Escape" && within && document.activeElement !== field) { event.preventDefault(); go(at); return; }
  if ((event.metaKey && event.key === "f") || (event.key === "/" && document.activeElement?.tagName !== "INPUT")) { event.preventDefault(); field.focus(); field.select(); }
});
// The page lays itself out by its own width: how many categories are tabs follows it.
across(kindsRow, '[aria-selected="true"]');
new ResizeObserver(() => {
  const wide = pageBox.clientWidth, now = wide < 560 ? "narrow" : wide < 900 ? "medium" : "wide";
  if (now === pageBox.dataset.w) return;
  pageBox.dataset.w = now;
  if (again && !one) again();
}).observe(pageBox);
drawNav();
// The page's size, once it has loaded: the app paints it whole when it hears this.
post("r 0 0");
