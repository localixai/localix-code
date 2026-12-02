//! The side's tree of files, an entry carried by the pointer (after `tree.ts`, which calls this).
//! Its card is the row's picture and name, drawn where the row is and told to the window as a
//! tab's is (`drag-start`), so the app draws it where the pointer is, over the pages and past the
//! window too; this page's own follows only where the app's does not (`CH()` says it does). Over
//! the tree, the folder it would go into is lit: the folder under the pointer, or the one the
//! entry there is in; a shut folder opens when the pointer rests on it, and the tree scrolls at
//! its top and bottom edges. Let go there, it moves; let go over the pages, the window says what
//! takes it; Escape puts it back.

/** The entry carried by the pointer, its card, and the folder it would go into. */
interface TreeCarried {
  item: TreeRow;
  id: number;
  card: HTMLDivElement;
  x: number;
  y: number;
  last: { clientX: number; clientY: number };
  into: string | null;
  rest: { p: string; timer: number } | null;
  tick: number;
}
/** The carry, as the tree's click hears it: whether a click is the one that ended a carry. */
interface TreeCarry {
  swallowed(): boolean;
}

function treeCarry(side: TreeSide, rows: TreeRows, wrote: (keep: boolean) => void): TreeCarry {
  const REST = 650, EDGE = 28;
  const { box, row: ROW, say } = side;
  const above = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
  let press: { item: TreeRow; id: number; x: number; y: number } | null = null, swallow = false;
  const taken = window.CH;
  window.CH = () => {
    taken?.();
    if (side.carried) side.carried.card.style.visibility = "hidden";
  };
  function lift(event: PointerEvent, pressed: { item: TreeRow; id: number }) {
    const row = rows.drawnOf(pressed.item.p), picture = row?.children[1];
    if (!row || !picture) return void (press = null);
    wrote(true);
    side.unsaid();
    const from = picture.getBoundingClientRect(), card = document.createElement("div");
    card.className = "fc";
    card.append(picture.cloneNode(true), Object.assign(document.createElement("span"), { textContent: pressed.item.name }));
    const left = Math.max(0, from.left - 6), top = row.getBoundingClientRect().top;
    Object.assign(card.style, { left: left + "px", top: top + "px", maxWidth: Math.max(60, innerWidth - left - 4) + "px" });
    document.body.append(card);
    const carried: TreeCarried = { item: pressed.item, id: pressed.id, card, x: event.clientX, y: event.clientY, last: event, into: null, rest: null, tick: 0 };
    side.carried = carried;
    box.setPointerCapture(pressed.id);
    press = null;
    const size = card.getBoundingClientRect();
    window.ipc?.postMessage("drag-start " + [event.clientX - left, event.clientY - top, left, top, size.width, size.height, innerHeight].map(Math.round).join(" "));
    document.documentElement.dataset.carry = "";
    carried.tick = requestAnimationFrame(carry);
    rows.draw();
  }
  // Once a frame while an entry is carried, from where the pointer last was.
  function carry() {
    const carried = side.carried;
    if (!carried) return;
    carried.tick = requestAnimationFrame(carry);
    const { last, item } = carried, room = box.getBoundingClientRect();
    carried.card.style.transform = "translate(" + (last.clientX - carried.x) + "px," + (last.clientY - carried.y) + "px)";
    const inside = last.clientX >= room.left && last.clientX < room.right && last.clientY >= room.top && last.clientY < room.bottom;
    let into: string | null = null, over: TreeRow | undefined;
    if (inside) {
      const near = Math.min(last.clientY - room.top, room.bottom - last.clientY);
      if (near < EDGE) box.scrollTop += (last.clientY - room.top < EDGE ? -1 : 1) * Math.ceil((EDGE - near) / 3);
      over = side.flat[Math.floor((last.clientY - room.top + box.scrollTop) / ROW)];
      into = !over ? "" : over.dir && !over.edit ? over.p : above(over.p);
      // Not where it is already, and a folder goes neither into itself nor under itself.
      if (into === above(item.p) || into === item.p || into.startsWith(item.p + "/")) into = null;
    }
    const resting = into !== null && over?.dir && !over.open && side.plain(over) ? over.p : null;
    if (resting !== carried.rest?.p) {
      clearTimeout(carried.rest?.timer);
      carried.rest = resting === null ? null : { p: resting, timer: setTimeout(() => {
        const shut = side.flat.find((one) => one.p === resting);
        if (side.carried && shut && !shut.open) side.toggle(shut);
      }, REST) };
    }
    const no = inside && into === null ? "no" : "";
    if (document.documentElement.dataset.carry !== no) document.documentElement.dataset.carry = no;
    if (into !== carried.into) {
      carried.into = into;
      box.toggleAttribute("data-into", into === "");
      rows.draw();
    }
  }
  function drop(kept: boolean) {
    if (!side.carried) return;
    const { item, into, last, card, id, rest, tick } = side.carried;
    side.carried = null;
    cancelAnimationFrame(tick);
    clearTimeout(rest?.timer);
    card.remove();
    if (box.hasPointerCapture(id)) box.releasePointerCapture(id);
    delete document.documentElement.dataset.carry;
    box.removeAttribute("data-into");
    window.ipc?.postMessage("drag-end");
    if (kept && into !== null) say("move " + item.p + "\n" + into);
    else if (kept && last.clientX >= innerWidth && last.clientY >= 0) say("drop " + Math.round(last.clientX) + " " + Math.round(last.clientY) + " " + item.p);
    swallow = true;
    setTimeout(() => (swallow = false), 0);
    rows.draw();
  }
  box.addEventListener("pointerdown", (event) => {
    const item = event.button === 0 && !event.ctrlKey ? side.itemOf(event.target) : undefined;
    press = item ? { item, id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  box.addEventListener("pointermove", (event) => {
    if (side.carried) {
      side.carried.last = { clientX: event.clientX, clientY: event.clientY };
      return void window.ipc?.postMessage("drag-at " + Math.round(event.screenX) + " " + Math.round(event.screenY));
    }
    if (press && event.buttons & 1 && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 5) lift(event, press);
  });
  box.addEventListener("pointerup", () => {
    press = null;
    drop(true);
  });
  box.addEventListener("pointercancel", () => {
    press = null;
    drop(false);
  });
  box.addEventListener("lostpointercapture", () => drop(false));
  window.addEventListener("keydown", (event) => {
    if (!side.carried || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    drop(false);
  }, true);
  window.addEventListener("blur", () => drop(false));
  // The click that ends a carry is the carry's: it is taken once, and the next is the tree's.
  return {
    swallowed() {
      if (!swallow) return false;
      swallow = false;
      return true;
    },
  };
}
