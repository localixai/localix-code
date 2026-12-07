//! A file edited in a tab. The desk opens it (O: its text as the disk holds it, and the text the
//! person left unsaved), shows a line of it (L), says when the disk changed under it (D) or the
//! file went (G), and answers a save (S). The page posts what the person did as one JSON message ("k" and it): `save` with
//! the text, `draft` with the text while it differs from the disk's, `clean` once it does not,
//! `follow` with a link of the document to another file, and `selection` with what is selected
//! (its lines, the columns of its ends, its text), told a moment after the person stops moving
//! it, for the chat of the session the file is in.
//! The text is the person's until they save it: nothing the disk does replaces what they typed.
//! A file the page can draw (Markdown) opens as a document to read, drawn from that same text.
//! The desk shows a place of it (L: a line, and a column of it when one is named).
"use strict";
const post = (text: string) => window.ipc && window.ipc.postMessage(text);
const say = (what: Said) => post("k" + JSON.stringify(what));
const { EditorState, Compartment, Text: Doc, Transaction, Prec, StateEffect, StateField } = CM.pkg["@codemirror/state"];
const { EditorView, Decoration, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  highlightSpecialChars, rectangularSelection, dropCursor } = CM.pkg["@codemirror/view"];
const { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, indentUnit } = CM.pkg["@codemirror/language"];
const { tags } = CM.pkg["@lezer/highlight"];

// A language's words, coloured by the page's own tokens: light and dark are the sheet's.
const coloured = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword], color: "var(--s-word)" },
  { tag: [tags.string, tags.special(tags.string), tags.character, tags.regexp, tags.escape], color: "var(--s-text)" },
  { tag: [tags.comment, tags.meta, tags.processingInstruction], color: "var(--s-note)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.name), tags.standard(tags.name), tags.propertyName, tags.attributeName, tags.unit, tags.color], color: "var(--s-value)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.macroName, tags.labelName], color: "var(--s-call)" },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.self, tags.annotation], color: "var(--s-kind)" },
  { tag: [tags.tagName, tags.inserted], color: "var(--s-tag)" },
  { tag: [tags.invalid, tags.deleted], color: "var(--s-bad)" },
  { tag: tags.heading, fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--s-value)", textDecoration: "underline" },
]);

// The page's own parts. It runs without the pages' kit, so it finds them itself; one missing
// is the page's own mistake, said where it is first read.
function part<T extends HTMLElement>(id: string, kind: { new (): T; prototype: T }): T {
  const node = document.getElementById(id);
  if (!(node instanceof kind)) throw new Error(`the page has no ${kind.name} #${id}`);
  return node;
}
const bar = part("bar", HTMLElement), said = part("said", HTMLElement);
const stage = part("w", HTMLElement), source = part("e", HTMLElement);
const reader = part("p", HTMLElement), turn = part("mode", HTMLButtonElement);
const dark = matchMedia("(prefers-color-scheme: dark)");
const scheme = new Compartment();
// The text as the disk holds it, the file's name, and what was sent to be saved and not answered.
let disk = Doc.empty, fileName = "", sending: Doc | null = null, gone = false;
let draftTimer: ReturnType<typeof setTimeout> | undefined, wasDirty = false;

const dirty = () => gone || !view.state.doc.eq(disk);
const textOf = (text: string) => Doc.of(text.split("\n"));

// The indent a file is written with: its first indented line's, else the language's own.
function indentOf(text: string, lang: string | undefined): string {
  const found = /^(\t+|[ ]{2,8})\S/m.exec(text.slice(0, 20000))?.[1];
  if (found) return found[0] === "\t" ? "\t" : " ".repeat(Math.min(found.length, 8));
  const of = lang ?? "";
  return ["go"].includes(of) ? "\t" : ["rust", "python", "java", "cpp", "php", "swift", "kotlin", "csharp"].includes(of) ? "    " : "  ";
}

function save(): boolean {
  if (sending || !dirty()) return true;
  sending = view.state.doc;
  say({ t: "save", text: sending.toString() });
  return true;
}

// What the bar says, and the buttons under it: each a word and what it does; none shuts it.
function tell(words: string, ...buttons: [word: string, press: () => unknown][]) {
  bar.querySelectorAll("button").forEach((button) => button.remove());
  said.textContent = words || "";
  bar.hidden = !words;
  for (const [word, press] of buttons) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = word;
    button.onclick = () => { tell(""); press(); attend(); };
    bar.append(button);
  }
  view.requestMeasure();
}

// The tab's title says the file is edited, and the desk keeps what is unsaved: told a moment
// after the person stops typing, and at once when the text is the disk's again.
function settle() {
  const now = dirty();
  document.title = (now ? "● " : "") + fileName;
  clearTimeout(draftTimer);
  if (now) draftTimer = setTimeout(() => say({ t: "draft", text: view.state.doc.toString() }), 400);
  else if (wasDirty) say({ t: "clean" });
  wasDirty = now;
}

// The keys the window's Pane menu has in every pane (docs/windows.md): ⌘D splits, ⌥⌘ and an
// arrow moves the keys to another pane. The editor's own bindings of them are left out, so the
// menu's item is the same over a file as over a terminal.
const TAKEN = new Set(["Mod-d", "Mod-Alt-ArrowLeft", "Mod-Alt-ArrowRight", "Mod-Alt-ArrowUp", "Mod-Alt-ArrowDown"]);
const ours = (bindings: readonly EditorKey[]) =>
  bindings.filter((binding) => !TAKEN.has(binding.key ?? "") && !TAKEN.has(binding.mac ?? ""));

// A fresh state for a file: its text, its language's words, its own indent, and nothing to undo.
function started(text: string, told: Partial<Opened>) {
  const lang = told.lang ? CM.langs[told.lang] : undefined, unit = indentOf(text, told.lang ?? undefined);
  return EditorState.create({
    doc: text,
    extensions: [
      lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), CM.commands.history(), drawSelection(), dropCursor(),
      EditorState.allowMultipleSelections.of(true), rectangularSelection(), indentOnInput(), bracketMatching(),
      CM.close.closeBrackets(), highlightActiveLine(), CM.search.highlightSelectionMatches(), CM.search.search({ top: false }),
      syntaxHighlighting(coloured), lang || [], told.wrap ? EditorView.lineWrapping : [],
      indentUnit.of(unit), EditorState.tabSize.of(unit === "\t" ? 4 : unit.length),
      scheme.of(EditorView.darkTheme.of(dark.matches)),
      EditorView.contentAttributes.of({ "aria-label": told.name || "File" }),
      Prec.highest(keymap.of([{ key: "Mod-s", run: save }])),
      keymap.of(ours([...CM.close.closeBracketsKeymap, ...CM.commands.defaultKeymap, ...CM.search.searchKeymap, ...CM.commands.historyKeymap, CM.commands.indentWithTab])),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) { settle(); draw(); }
        if (update.docChanged || update.selectionSet) selecting();
      }),
    ],
  });
}

const view = new EditorView({ parent: source, state: started("", {}) });
dark.addEventListener("change", () => view.dispatch({ effects: scheme.reconfigure(EditorView.darkTheme.of(dark.matches)) }));
// The person's font changed (Settings): the text is measured again.
addEventListener("desk-look", () => view.requestMeasure());
addEventListener("focus", () => attend());

// The document a Markdown file is read as: the vendored renderer draws the editor's own text,
// so what is read is what a save would write, an edit by another hand shows as it lands, and
// the person's place in each stays as they turn between the two. A picture is its words, a
// link to the web opens a tab of its own, and one to a file of the project opens that file.
let drawn: Drawn | null = null, reading = false;
const picture: DrawnPicture =
  (props) => ({ tag: "span", props: { className: "pic" }, children: [typeof props.alt === "string" && props.alt || "Image"] });
function draw() {
  if (reading) drawn?.update(view.state.doc.toString());
}
// The keys go to what is shown: the document scrolls, the text is typed into.
function attend() {
  if (reading) reader.focus(); else view.focus();
}
function read(on: boolean) {
  if (on && !drawn && CM.preview) {
    const sheet = document.createElement("style");
    sheet.textContent = CM.preview.sheet;
    document.head.prepend(sheet);
    drawn = CM.preview.mount(reader, { html: CM.preview.html, highlight: CM.preview.highlight, headingIds: true, components: { img: picture } });
  }
  reading = on;
  reader.hidden = !on;
  source.hidden = on;
  turn.toggleAttribute("data-reading", on);
  turn.title = on ? "Edit text" : "Show preview";
  turn.setAttribute("aria-label", turn.title);
  draw();
  if (!on) view.requestMeasure();
  attend();
}
turn.onclick = () => read(!reading);
reader.addEventListener("click", (event) => {
  const link = event.target instanceof Element && event.target.closest("a[href]");
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (/^https?:\/\//i.test(href)) post("o " + href);
  else if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
  else if (!/^[a-z][a-z\d+.-]*:/i.test(href)) say({ t: "follow", href });
});
// The keys the text's own map holds, where the document is shown and the text has no focus:
// Save, and the turn between the two (⇧⌘V), which the text answers too.
window.addEventListener("keydown", (event) => {
  if (!event.metaKey || event.ctrlKey || event.altKey || turn.hidden) return;
  const key = event.key.toLowerCase();
  if (key === "v" && event.shiftKey) read(!reading);
  else if (key === "s" && !event.shiftKey && reading) save();
  else return;
  event.preventDefault();
}, true);

// A long line scrolled sideways passes under the line numbers, which stand on the window's own
// ground with none of theirs: what is under them is cut away (the page's sheet, `data-cut`).
const scroller = view.scrollDOM;
let cut = 0;
scroller.addEventListener("scroll", () => {
  if (scroller.scrollLeft === cut) return;
  cut = scroller.scrollLeft;
  scroller.toggleAttribute("data-cut", cut > 0);
  scroller.style.setProperty("--cut", cut + "px");
  scroller.style.setProperty("--edge", cut + view.contentDOM.offsetLeft + "px");
}, { passive: true });

// What is selected, told a moment after it stops changing and only when it changed: its lines
// and the columns of its ends, each from 1 and both ends in it (a selection that ends at a
// line's start ends on the line before, its newline the column past the line's text), and its
// text while it is short enough for a chat to take. Only the cursor: all of it null.
const SELECTED_MOST = 100 * 1024;
let selectTimer: ReturnType<typeof setTimeout> | undefined, selectedSaid = "";
function selecting() {
  clearTimeout(selectTimer);
  selectTimer = setTimeout(() => {
    const doc = view.state.doc, { from, to, empty } = view.state.selection.main;
    let told: Said = { t: "selection", lines: null, cols: null, text: null };
    if (!empty) {
      const first = doc.lineAt(from), last = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to);
      told = {
        t: "selection",
        lines: { start: first.number, end: last.number },
        cols: { start: from - first.from + 1, end: Math.max(1, to - last.from) },
        text: to - from <= SELECTED_MOST ? doc.sliceString(from, to) : null,
      };
    }
    const now = JSON.stringify(told);
    if (now !== selectedSaid) say(told);
    selectedSaid = now;
  }, 150);
}

// The one stretch where `now` differs from the editor's text, as a change of it.
function differing(now: Doc) {
  const was = view.state.doc, a = was.toString(), b = now.toString();
  let start = 0;
  const most = Math.min(a.length, b.length);
  while (start < most && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) { endA--; endB--; }
  return { from: start, to: endA, insert: b.slice(start, endB) };
}

// The editor's text made the disk's: by another hand (kept out of what Undo steps through, the
// cursor where it was) or by the person's choice (a step of its own they can undo, never joined
// to what they typed a moment before).
function take(byPerson: boolean) {
  if (view.state.doc.eq(disk)) return;
  const how = byPerson ? [Transaction.userEvent.of("reload")] : [Transaction.addToHistory.of(false), Transaction.remote.of(true)];
  view.dispatch({ changes: differing(disk), annotations: how });
}

function conflict(words: string) {
  tell(words, ["Reload", () => { take(true); settle(); }], ["Keep Mine", () => {}]);
}

// The line the desk took the person to, lit a moment as any place gone to is (`.revealed` of
// frame.css, page/reveal.ts): a line decoration, so the editor keeps it as it draws its lines.
const LIT_MS = 1600; // `.revealed`'s length in frame.css
const litLine = StateEffect.define<number | null>();
const litField = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(litLine)) continue;
      return effect.value === null ? Decoration.none
        : Decoration.set([Decoration.line({ class: "revealed" }).range(effect.value)]);
    }
    return marks.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});
let litTimer = 0;

// Line `n` shown, the cursor at its column `col` (from 1), else at its start, and the line lit:
// a line is of the text, so the text is what shows.
function show(n: number, col?: number | null) {
  if (reading) read(false);
  const line = view.state.doc.line(Math.max(1, Math.min(n, view.state.doc.lines)));
  const at = line.from + Math.max(0, Math.min((col || 1) - 1, line.length));
  const effects = [EditorView.scrollIntoView(at, { y: "center" }), litLine.of(line.from)];
  if (!view.state.field(litField, false)) effects.push(StateEffect.appendConfig.of(litField));
  view.dispatch({ selection: { anchor: at }, effects });
  clearTimeout(litTimer);
  litTimer = setTimeout(() => view.dispatch({ effects: litLine.of(null) }), LIT_MS);
}
window.L = show;

// The file opened: `told.text` is the disk's, `told.draft` what the person left unsaved (and
// `told.moved`: the disk changed since they did).
window.O = (told: Opened) => {
  fileName = told.name;
  disk = textOf(told.text);
  gone = false;
  sending = null;
  view.setState(started(told.draft == null ? told.text : told.draft, told));
  tell("");
  // A file the page draws opens as the document, with the text a click away; one with text
  // left unsaved, or opened at a line, opens as its text, which is what was asked for.
  const draws = !!(told.read && CM.preview);
  turn.hidden = !draws;
  stage.toggleAttribute("data-read", draws);
  read(draws && told.draft == null && !told.line);
  if (told.draft != null && told.moved && dirty()) conflict("This file changed on disk since you edited it.");
  if (told.line) show(told.line, told.col);
  // A file opened anew has nothing selected, whatever the one before had.
  selectedSaid = "";
  selecting();
  wasDirty = false;
  settle();
  attend();
};

// The disk changed under the file: a text the person did not touch follows it; one they did
// stays theirs, and they are asked.
window.D = (told: { text: string }) => {
  const clean = !dirty();
  disk = textOf(told.text);
  gone = false;
  if (clean) take(false);
  else if (dirty()) conflict("This file changed on disk.");
  else tell("");
  settle();
};

// The file went from the disk: the text stays, to be saved again.
window.G = () => {
  gone = true;
  tell("This file was deleted or moved.", ["Save", save]);
  settle();
};

// A save answered: kept (the disk's text is what was sent), or why not.
window.S = (told: Answered) => {
  const sent = sending;
  sending = null;
  if (told.ok && sent) {
    disk = sent;
    gone = false;
    tell("");
  } else if (!told.conflict) {
    tell("Could not save: " + (told.why || "the disk refused it") + ".", ["Try Again", save]);
  }
  settle();
};

post("r 0 0");

/** A file as the desk opens it (`editor.rs`): its text as the disk holds it, what the person left
 *  unsaved, whether the disk changed since, and the place to show. */
interface Opened {
  name: string;
  lang: string | null;
  wrap: boolean;
  read: boolean;
  text: string;
  draft: string | null;
  moved: boolean;
  line: number | null;
  col: number | null;
}

/** A save answered: kept, refused as the disk changed under it, or why not. */
interface Answered {
  ok: boolean;
  conflict?: boolean;
  why?: string;
}

/** What the page tells the desk the person did. */
type Said =
  | { t: "save" | "draft"; text: string }
  | { t: "clean" }
  | { t: "follow"; href: string }
  | { t: "selection"; lines: { start: number; end: number } | null; cols: { start: number; end: number } | null; text: string | null };

/** The window's native channel, and what the desk calls on the page. */
interface Window {
  ipc?: { postMessage(text: string): void };
  L: typeof show;
  O(told: Opened): void;
  D(told: { text: string }): void;
  G(): void;
  S(told: Answered): void;
}
