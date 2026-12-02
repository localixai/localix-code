//! The side's tree of files, its keys (after `tree.ts`, which calls this): a name written in a
//! row, as the app asks for it (`TE`), and the keyboard that moves the pick, opens and shuts
//! folders, opens files, names an entry anew and moves it to the Trash.

/** A name asked of the person (tree.rs `writes`): a new file's or folder's in folder `p`, or
 *  entry `p`'s own. */
interface TreeAsk { k: string; p: string; make: "file" | "dir" | null }
/** The name being written: of a new file or folder (`make`) in folder `dir`, else entry `p`'s. */
interface TreeEdit {
  make?: "file" | "dir";
  dir?: string;
  p?: string;
  input: HTMLInputElement;
  from: string;
  focused?: boolean;
}

function treeKeys(side: TreeSide, rows: TreeRows): { wrote(keep: boolean, key?: boolean): void } {
  const { box, row: ROW, say } = side;
  // A name taken from the person, as the app asks for it: a new file's or folder's (`make`) in
  // folder `p`, in a row of its own at the head of that folder, which opens for it; else entry
  // `p`'s own, in its row, with what stands before its last dot selected. Return or leaving the
  // field keeps the name, Escape lets it go.
  window.TE = (told) => {
    const { model } = side;
    if (!model || model.k !== told.k) return;
    wrote(false);
    side.unsaid();
    const from = told.make ? "" : told.p.slice(told.p.lastIndexOf("/") + 1);
    const input = Object.assign(document.createElement("input"), { className: "fx", value: from, spellcheck: false });
    for (const name of ["autocapitalize", "autocomplete", "autocorrect"]) input.setAttribute(name, "off");
    input.setAttribute("aria-label", told.make === "dir" ? "Name of the new folder" : told.make ? "Name of the new file" : "New name of " + from);
    side.edit = told.make ? { make: told.make, dir: told.p, input, from } : { p: told.p, input, from };
    if (told.make && told.p && !(model.open.has(told.p) && model.dirs.has(told.p))) {
      const row = side.flat.find((item) => item.p === told.p);
      if (row) side.toggle(row);
      // A folder that does not open takes no name.
      const asked = side.edit;
      setTimeout(() => {
        if (side.edit === asked && !input.isConnected) wrote(false);
      }, 2000);
    }
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      wrote(event.key === "Enter", true);
    });
    input.addEventListener("blur", () => {
      if (side.edit?.input === input) wrote(true);
    });
    for (const kind of ["click", "dblclick", "pointerdown", "contextmenu"]) input.addEventListener(kind, (event) => event.stopPropagation());
    side.flatten();
    const at = side.flat.findIndex(rows.written);
    if (at >= 0) {
      const top = at * ROW;
      if (top < box.scrollTop) box.scrollTop = top;
      else if (top + ROW > box.scrollTop + box.clientHeight) box.scrollTop = top + ROW - box.clientHeight;
    }
    rows.draw();
  };
  // The name written is kept (said to the window, which answers with the tree as it then is) or
  // let go; the tree has the keyboard again when a key ended it.
  function wrote(keep: boolean, key?: boolean) {
    if (!side.edit) return;
    const { input, make, dir, p, from } = side.edit, name = input.value.trim();
    side.edit = null;
    if (keep && name && name !== from) say(make ? "make " + make + " " + dir + "\n" + name : "name " + p + "\n" + name);
    side.flatten();
    if (key) box.focus();
    rows.draw();
  }
  // The keyboard: the arrows up and down move the pick, right opens a folder or goes into it,
  // left shuts it or goes to the folder it is in; Return or Space opens a file or turns a folder;
  // F2 names the entry anew, and Command-Delete moves it to the Trash.
  box.addEventListener("keydown", (event) => {
    const { flat, model, plain, toggle } = side;
    if (!flat.length || !model) return;
    const at = flat.findIndex((item) => item.p === side.pick), item = flat[at];
    if (event.metaKey && !event.ctrlKey && !event.altKey && event.key === "Backspace" && item) {
      event.preventDefault();
      side.unsaid();
      return void say("trash " + item.p);
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "F2" && item) {
      event.preventDefault();
      return void window.TE({ k: model.k, p: item.p, make: null });
    }
    side.unsaid();
    // The rows as they are now: what was refused is gone from them.
    const rowsNow = side.flat;
    const step = (by: number) => {
      let to = at + by;
      while (rowsNow[to] && !plain(rowsNow[to])) to += by;
      return rowsNow[to] ? to : at;
    };
    const first = rowsNow.findIndex(plain), last = rowsNow.findLastIndex(plain);
    let to: number;
    if (event.key === "ArrowDown") to = at < 0 ? first : step(1);
    else if (event.key === "ArrowUp") to = at < 0 ? first : step(-1);
    else if (event.key === "Home") to = first;
    else if (event.key === "End") to = last;
    else if (event.key === "ArrowRight" && item?.dir) to = item.open ? ((rowsNow[at + 1]?.depth ?? -1) > item.depth ? step(1) : at) : (toggle(item), at);
    else if (event.key === "ArrowLeft" && item) {
      if (item.dir && item.open) toggle(item), to = at;
      else to = rowsNow.findLastIndex((one, place) => place < at && one.depth < item.depth);
    } else if ((event.key === "Enter" || event.key === " ") && item) {
      if (item.dir) toggle(item);
      else say("act " + item.p);
      to = at;
    } else if (event.key === "Escape") return void box.blur();
    else return;
    event.preventDefault();
    if (to >= 0 && to !== at) side.pickAt(to);
  });
  return { wrote };
}
