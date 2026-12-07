//! The side's tree of files, its rows (after `tree.ts`, which calls this): only the rows in view
//! are drawn, each one height and set at its place, at most once a frame; a row is set from its
//! entry by writing only what differs, so a row under the pointer stays as it is.

/** What the tree's rows give its other parts: drawing, the row a name is written in, and the
 *  row drawn for an entry. */
interface TreeRows {
  draw(): void;
  written(item: TreeRow): boolean;
  drawnOf(path: string): HTMLDivElement | undefined;
}

function treeRows(side: TreeSide): TreeRows {
  const OVER = 8, INDENT = 12;
  const { box, sheet, row: ROW } = side;
  // The rows drawn by their paths, and how many were ever made (each one's id).
  const drawn = new Map<string, HTMLDivElement>();
  let made = 0;
  // Drawn at most once a frame; a concealed window, whose frames WebKit may hold, still draws.
  let frame = 0, late = 0;
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(paint);
    late = setTimeout(paint, 150);
  }
  function paint() {
    cancelAnimationFrame(frame);
    clearTimeout(late);
    frame = late = 0;
    if (!document.documentElement.hasAttribute("data-files")) return;
    const { flat, edit } = side;
    if (!flat.length) {
      drawn.clear();
      sheet.style.height = "";
      box.removeAttribute("aria-activedescendant");
      return void sheet.replaceChildren(...(side.model ? [emptied("No Files")] : []));
    }
    sheet.querySelector(".empty")?.remove();
    sheet.style.height = flat.length * ROW + "px";
    const from = Math.max(0, Math.floor(box.scrollTop / ROW) - OVER);
    const to = Math.min(flat.length, Math.ceil((box.scrollTop + box.clientHeight) / ROW) + OVER);
    const wanted = new Set<string>();
    let active = "";
    // The row a name is written in stays drawn wherever the tree is scrolled to.
    const places = Array.from({ length: Math.max(0, to - from) }, (_, at) => from + at);
    const writing = edit ? flat.findIndex(written) : -1;
    if (writing >= 0 && (writing < from || writing >= to)) places.push(writing);
    for (const at of places) {
      const item = flat[at];
      if (!item) continue;
      wanted.add(item.p);
      let row = drawn.get(item.p);
      if (!row) {
        row = entry();
        drawn.set(item.p, row);
        sheet.append(row);
      }
      patch(row, item, at);
      if (item.p === side.pick) active = row.id;
    }
    for (const [path, row] of drawn) {
      if (wanted.has(path)) continue;
      row.remove();
      drawn.delete(path);
    }
    if (active) box.setAttribute("aria-activedescendant", active);
    else box.removeAttribute("aria-activedescendant");
    if (edit && !edit.focused && edit.input.isConnected) {
      edit.focused = true;
      edit.input.focus();
      const dot = edit.from.lastIndexOf(".");
      edit.input.setSelectionRange(0, dot > 0 ? dot : edit.from.length);
    }
  }
  function written(item: TreeRow) {
    const { edit } = side;
    return !!edit && (edit.make ? !!item.edit : item.p === edit.p);
  }
  function entry() {
    const row = document.createElement("div");
    row.id = "fe" + ++made;
    for (const part of ["ch", "fi", "fn"]) row.append(Object.assign(document.createElement("span"), { className: part }));
    return row;
  }
  // A row set from its entry: only what differs is written, so a row under the pointer stays.
  function patch(row: HTMLDivElement, item: TreeRow, at: number) {
    const set = (name: string, value: string | null) => {
      if (value === null) row.removeAttribute(name);
      else if (row.getAttribute(name) !== value) row.setAttribute(name, value);
    };
    const top = at * ROW + "px", pad = 4 + item.depth * INDENT + "px";
    if (row.style.top !== top) row.style.top = top;
    if (row.style.paddingLeft !== pad) row.style.paddingLeft = pad;
    // The entry the app took the person to is lit a moment (`.revealed`, reveal.ts; tree.ts `light`).
    const lit = item.p === side.lit ? " revealed" : "";
    const kind = (item.more ? "fe more" : item.note ? "fe note" : "fe") + lit;
    if (row.className !== kind) row.className = kind;
    const [turn, picture, name] = row.children;
    if (!turn || !(picture instanceof HTMLElement) || !name) return;
    if (!!item.dir !== !!turn.firstChild) turn.replaceChildren(...(item.dir ? [glyph("down")] : []));
    const open = item.dir && (item.open || side.opening.has(item.p));
    const look = item.more ? "" : item.dir ? (open ? "folder-open" : "folder") : item.icon;
    if (picture.dataset.i !== look) {
      picture.dataset.i = look;
      picture.replaceChildren(...(look ? [pictured(look)] : []));
    }
    const { edit, carried, pick } = side;
    if (edit && written(item)) {
      if (name.firstChild !== edit.input) name.replaceChildren(edit.input);
    } else if (name.firstElementChild || name.textContent !== item.name) name.textContent = item.name;
    const entry = side.plain(item);
    set("role", entry ? "treeitem" : item.note ? "alert" : "none");
    set("aria-level", entry ? String(item.depth + 1) : null);
    set("aria-expanded", item.dir && !item.edit ? String(open) : null);
    set("aria-selected", entry ? String(item.p === pick) : null);
    set("data-pick", item.p === pick ? "" : null);
    set("data-held", carried?.item.p === item.p ? "" : null);
    set("data-into", carried && carried.into === item.p && item.dir ? "" : null);
    set("title", entry ? item.p : item.note ? item.name : null);
    row.dataset.p = item.p;
  }
  // The pictures came: every row's is drawn again.
  picturesCame.push(() => {
    for (const row of drawn.values()) {
      const picture = row.children[1];
      if (picture instanceof HTMLElement) delete picture.dataset.i;
    }
    draw();
  });
  return { draw, written, drawnOf: (path) => drawn.get(path) };
}
