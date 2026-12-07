//! The side's tree of files (tree.rs): the shown project's folder with the entries of its open
//! folders, as the app last told them. The page holds what it was told and is given only what
//! changed; it draws only the rows in view, each one height, so a folder of thousands costs what
//! a screenful does. What the person does is said to the window (`tree open src`), which answers
//! with the tree as it then is: a folder shut closes at once, one opened fills as its entries come.
//! A name is written in the row itself (a new entry's in a row of its own); an entry is dragged
//! into a folder of the tree, or out over the pages, where the window says what takes it; and
//! what the app would not do is said under the entry it was asked of. The rows are drawn by
//! `tree_rows.ts`, the keys and the name written are `tree_keys.ts`'s, the carry `tree_carry.ts`'s.

/** One folder of a tree as the app tells it (tree.rs `drawn`): its path, its folders' names,
 *  its files each with its picture's name, and how many more it holds. */
interface TreeDir { p: string; d: string[]; f: [string, string][]; m: number }
/** A tree as the app tells it (tree.rs `told`): whole, or what changed, and the entry to pick. */
interface TreeTold {
  k: string;
  root: string;
  name: string | null;
  whole: boolean;
  open: string[];
  dirs: TreeDir[];
  pick?: string | null;
}
/** What the app would not do of entry `p`, and why (tree.rs `refused`). */
interface TreeRefusal { k: string; p: string; why: string }
/** What the page holds of a project's tree: its key, its open folders, and their entries. */
interface TreeModel { k: string; dirs: Map<string, TreeDir>; open: Set<string>; shown?: boolean }
/** A row of the tree: an entry, a folder's "more", what was refused, or a name being written. */
interface TreeRow {
  p: string;
  name: string;
  depth: number;
  dir?: boolean;
  open?: boolean;
  icon?: string;
  more?: true;
  note?: true;
  edit?: true;
}
/** The tree as its scripts share it: what it holds, and what each may do of the others'. */
interface TreeSide {
  readonly box: HTMLDivElement;
  readonly sheet: HTMLDivElement;
  /** Each row's height. */
  readonly row: number;
  model: TreeModel | null;
  flat: TreeRow[];
  pick: string | null;
  /** The entry the app took the person to, lit a moment as any place gone to is (reveal.ts). */
  lit: string | null;
  edit: TreeEdit | null;
  carried: TreeCarried | null;
  /** Folders asked to open whose entries have not come, each with its timer. */
  readonly opening: Map<string, number>;
  say(what: string): void;
  plain(item: TreeRow | undefined): boolean;
  itemOf(node: EventTarget | null): TreeRow | undefined;
  flatten(): void;
  toggle(item: TreeRow): void;
  pickAt(at: number): void;
  unsaid(): void;
}
/** The side's views. */
type SideView = "sessions" | "files" | "git";
/** The Git view (git-status.tsx), as the side mounts it. */
interface SideGit {
  repaint(): void;
  visible(shown: boolean): void;
  project(key: string): void;
  tell(key: string, state: object | null): void;
}
/** What the window calls on the side, and what the strip's bundle gives it. */
interface Window {
  FI(given: Partial<Record<string, string>>): void;
  mountGit(node: HTMLElement, picture: (name: string) => string | null): SideGit;
  mountSidebarViews(node: HTMLElement, choose: (view: SideView) => void): (view: SideView) => void;
  GP(key: string): void;
  Git(key: string, state: object | null): void;
  SV(next: SideView): void;
  Sessions(): void;
  FO(shown: boolean): void;
  TR(told: TreeTold | null): void;
  TE(told: TreeAsk): void;
  TW(told: TreeRefusal): void;
  CH?: () => void;
}
// What the strip's own script gives the tree: its line glyphs by name, and an empty place's one
// line. The SVG namespace is the pages' kit's.
declare function glyph(name: string): SVGSVGElement;
declare function emptied(words: string): HTMLDivElement;

// The pictures (file_icons.rs), each a drawing given as text and read as data, never as script:
// a tree's entry has one, and so has a tab that shows a file. One copy of each is kept out of
// sight, made the first time something names it; what shows a picture points at it, so a thousand
// files of one kind are one drawing. Whoever draws them is told when they come (`picturesCame`).
const keptPictures = byId("fp", Element), placedPictures = new Set<string>();
const picturesCame: (() => void)[] = [];
let pictures: Partial<Record<string, string>> = {};
function pictured(name: string) {
  const mark = document.createElementNS(SVG, "svg"), use = document.createElementNS(SVG, "use");
  if (!placedPictures.has(name)) {
    const drawing = new DOMParser().parseFromString(pictures[name] || "", "image/svg+xml").documentElement;
    if (drawing.nodeName !== "svg") return mark;
    const symbol = document.createElementNS(SVG, "symbol");
    symbol.id = "fi-" + name;
    symbol.setAttribute("viewBox", drawing.getAttribute("viewBox") || "0 0 32 32");
    symbol.append(...[...drawing.childNodes].map((node) => document.importNode(node, true)));
    keptPictures.append(symbol);
    placedPictures.add(name);
  }
  use.setAttribute("href", "#fi-" + name);
  mark.append(use);
  return mark;
}
window.FI = (given) => {
  pictures = given;
  for (const came of picturesCame) came();
};
if (document.documentElement.dataset.part === "side") {
  const ROW = 24;
  const box = byId("ft", HTMLDivElement), sheet = byId("fr", HTMLDivElement);
  const say = (what: string) => window.ipc?.postMessage("tree " + what);
  let view: SideView = "sessions";
  // The Git view (git-status.tsx) posts itself (`git refresh`, `git diff`, `git do`, `git hidden`)
  // and is told `Git(project, state)`; it draws the tree's pictures, so it is told when they come.
  const checkout = window.mountGit(byId("git-view", HTMLDivElement),
    (name) => pictured(name).firstElementChild?.getAttribute("href") ?? null);
  picturesCame.push(checkout.repaint);
  window.GP = checkout.project;
  window.Git = checkout.tell;
  function paintView(next: SideView) {
    const was = view;
    if (was === "files" && next !== "files") remember();
    view = next;
    document.documentElement.toggleAttribute("data-files", view === "files");
    document.documentElement.toggleAttribute("data-git", view === "git");
    showSidebar(view);
    // A list hidden loses where it was scrolled: shown again, it is put back.
    if (next === "files" && was !== "files") restore();
  }
  function chooseView(next: SideView) {
    paintView(next);
    checkout.visible(next === "git");
    say(next === "files" ? "files on" : "files off");
  }
  const showSidebar = window.mountSidebarViews(byId("side-views", HTMLDivElement), chooseView);
  // The window brings a view in front as the person's click on its tab does (a chat's Changes
  // chip followed: the Git view).
  window.SV = (next) => {
    if (next !== view) chooseView(next);
  };
  window.Sessions = () => {
    paintView("sessions");
    checkout.visible(false);
  };
  // Where each project's tree was scrolled and what was picked in it, by the project's key: the
  // window may say for a moment that it shows no tree, the Files view may be hidden, or the person
  // goes to another project and back, and the tree shown again is as it was, not at its top.
  const kept = new Map<string, { top: number; pick: string | null }>();
  function remember() {
    if (side.model && side.flat.length && view === "files") kept.set(side.model.k, { top: box.scrollTop, pick: side.pick });
  }
  function restore() {
    const back = side.model && kept.get(side.model.k);
    if (!back) return;
    sheet.style.height = side.flat.length * ROW + "px";
    box.scrollTop = back.top;
    draw();
  }
  // What was refused and under which entry.
  let note: { p: string; why: string; shown?: boolean } | null = null;
  const settled = (path: string) => {
    clearTimeout(side.opening.get(path));
    side.opening.delete(path);
  };
  // What the page holds (the project's key, the open folders' paths, and each one's entries),
  // the rows from top to bottom, the path of the one picked, the name being written, and the
  // entry carried by the pointer; and what each part of the tree does of the others'.
  const side: TreeSide = {
    box, sheet, row: ROW, model: null, flat: [], pick: null, lit: null, edit: null, carried: null, opening: new Map(),
    say, flatten, toggle, pickAt, unsaid,
    plain: (item) => !!item && !item.more && !item.note && !item.edit,
    itemOf: (node) => {
      const row = node instanceof Element ? node.closest(".fe") : null;
      const path = row instanceof HTMLElement ? row.dataset.p : undefined;
      const item = path === undefined ? undefined : side.flat.find((one) => one.p === path);
      return item && side.plain(item) ? item : undefined;
    },
  };
  function flatten() {
    const { model, edit } = side, flat: TreeRow[] = side.flat = [];
    const walk = (path: string, depth: number) => {
      const dir = model?.dirs.get(path);
      if (!model || !dir) return;
      const under = path ? path + "/" : "";
      // No name holds a line break: these rows' keys are no entry's path.
      const said = (p: string) => {
        if (note?.p !== p || note.shown) return;
        note.shown = true;
        flat.push({ p: p + "\n!", name: note.why, depth, note: true });
      };
      if (edit?.make && edit.dir === path) flat.push({ p: under + "\n+", name: "", depth, dir: edit.make === "dir", edit: true });
      for (const name of dir.d) {
        const p = under + name, open = model.open.has(p) && model.dirs.has(p);
        flat.push({ p, name, depth, dir: true, open });
        said(p);
        if (open) walk(p, depth + 1);
      }
      for (const [name, icon] of dir.f) {
        flat.push({ p: under + name, name, depth, icon });
        said(under + name);
      }
      // No name holds a line break: this row's key is no entry's path.
      if (dir.m) flat.push({ p: under + "\n", name: dir.m.toLocaleString("en-US") + " more", depth, more: true });
    };
    if (note) note.shown = false;
    if (model) walk("", 0);
    // What was refused of an entry that is not in sight is said first of all.
    if (model && note && !note.shown) flat.unshift({ p: "\n!", name: note.why, depth: 0, note: true });
    if (edit && !edit.make && !flat.some((item) => item.p === edit.p)) side.edit = null;
    if (side.pick !== null && !flat.some((item) => item.p === side.pick)) side.pick = null;
  }
  const rows = treeRows(side), draw = rows.draw;
  // What was refused is said till the person does the next thing in the tree.
  function unsaid() {
    if (!note) return;
    note = null;
    flatten();
  }
  function toggle(item: TreeRow) {
    const { model, opening } = side;
    if (item.open && model) {
      for (const path of [...model.open]) if (path === item.p || path.startsWith(item.p + "/")) model.open.delete(path);
      settled(item.p);
      flatten();
      say("shut " + item.p);
    } else if (!item.open && !opening.has(item.p)) {
      opening.set(item.p, setTimeout(() => {
        opening.delete(item.p);
        draw();
      }, 1500));
      say("open " + item.p);
    }
    draw();
  }
  // Entry `path` lit as a place gone to is (`.revealed`, reveal.ts), for as long; the rows are
  // drawn and reused as the tree scrolls, so the light is the tree's, kept by path, not a row's.
  function light(path: string | null) {
    side.lit = path;
    draw();
    setTimeout(() => {
      if (side.lit !== path) return;
      side.lit = null;
      draw();
    }, REVEAL_LIT_MS);
  }
  // The pick moved to row `at`, and the tree scrolled so that it shows.
  function pickAt(at: number) {
    const item = side.flat[at];
    if (!item || !side.plain(item)) return;
    side.pick = item.p;
    const top = at * ROW;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + ROW > box.scrollTop + box.clientHeight) box.scrollTop = top + ROW - box.clientHeight;
    draw();
  }
  // Whether the files show.
  window.FO = (shown) => {
    if (view !== "git") paintView(shown ? "files" : "sessions");
    if (view === "files") draw();
  };
  // The tree as told: whole, or what changed of the one the page holds; none takes it away.
  window.TR = (told) => {
    if (!told) {
      remember();
      side.model = null;
      for (const path of [...side.opening.keys()]) settled(path);
    } else {
      const other = !side.model || side.model.k !== told.k;
      if (other && !told.whole) return;
      if (other) {
        side.pick = kept.get(told.k)?.pick ?? null;
        box.scrollTop = 0;
        for (const path of [...side.opening.keys()]) settled(path);
      }
      if (told.whole) side.model = { k: told.k, dirs: new Map(), open: new Set() };
      const model = side.model;
      // Never: a tree of another project comes whole.
      if (!model) return;
      model.open = new Set(told.open);
      for (const dir of told.dirs) model.dirs.set(dir.p, dir);
      for (const path of [...model.dirs.keys()]) if (!model.open.has(path)) model.dirs.delete(path);
      for (const path of [...side.opening.keys()]) if (model.open.has(path)) settled(path);
      box.setAttribute("aria-label", told.name ? "Files of " + told.name : "Files");
      folderName.textContent = told.name || "";
    }
    flatten();
    if (told && side.model && !side.model.shown) {
      side.model.shown = true;
      restore();
    }
    // The entry the person just made, named or moved is picked where it is now, and in sight.
    const made = told?.pick == null ? -1 : side.flat.findIndex((item) => item.p === told.pick);
    if (made >= 0) {
      pickAt(made);
      light(side.flat[made]?.p ?? null);
    }
    draw();
  };
  const { wrote } = treeKeys(side, rows);
  // What the app would not do, said under the entry it was asked of.
  window.TW = (told) => {
    if (!side.model || side.model.k !== told.k) return;
    note = { p: told.p, why: told.why };
    flatten();
    const at = side.flat.findIndex((item) => item.note);
    if (at * ROW < box.scrollTop) box.scrollTop = at * ROW;
    else if ((at + 1) * ROW > box.scrollTop + box.clientHeight) box.scrollTop = (at + 1) * ROW - box.clientHeight;
    draw();
  };
  box.addEventListener("scroll", () => {
    remember();
    draw();
  }, { passive: true });
  new ResizeObserver(draw).observe(box);
  // A click picks an entry and opens or shuts a folder; a double click opens a file.
  box.addEventListener("click", (event) => {
    // The click that ends a carry is the carry's.
    if (carrying.swallowed()) return;
    unsaid();
    const item = side.itemOf(event.target);
    side.pick = item ? item.p : null;
    if (item?.dir) toggle(item);
    else draw();
  });
  box.addEventListener("dblclick", (event) => {
    const item = side.itemOf(event.target);
    if (item && !item.dir) say("act " + item.p);
  });
  // The view's band names the project's folder, whole: in a narrow side the name scrolls
  // sideways (`across`) beside its button, which opens that folder's menu under it.
  const folderName = byId("fhn", HTMLElement), folderMenu = byId("fhm", HTMLButtonElement);
  across(folderName);
  folderMenu.addEventListener("click", () => {
    if (!side.model) return;
    unsaid();
    side.pick = null;
    draw();
    const at = folderMenu.getBoundingClientRect();
    say("menu " + Math.round(at.left) + " " + Math.round(at.bottom + 4));
  });
  // The menu of the entry under the pointer, or of the project's folder where there is none.
  box.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (!side.model) return;
    unsaid();
    const item = side.itemOf(event.target);
    side.pick = item ? item.p : null;
    draw();
    say("menu " + Math.round(event.clientX) + " " + Math.round(event.clientY) + (item ? " " + item.p : ""));
  });
  box.addEventListener("focus", () => {
    if (side.pick === null) pickAt(side.flat.findIndex(side.plain));
  });
  const carrying = treeCarry(side, rows, wrote);
}
