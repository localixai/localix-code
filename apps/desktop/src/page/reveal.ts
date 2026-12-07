//! Where the app takes the person, shown: a place it names (a Settings section, a row, a card, a
//! block of a diff) brought to the middle of what scrolls it and lit for a moment, quietly
//! (`.revealed` in frame.css: a line and a tint of the text's colour that fade, never the accent).
//! One mechanism for every page that is gone to: a page joins this script and names its places
//! by `id` or `data-target`; the app says `revealTarget("<name>")`, and so does the page itself
//! when a click of its own goes somewhere in it. Inlined into every such page, before its own.

// How long a place stays lit: long enough to be found by an eye that was elsewhere, gone before
// it reads as a state (frame.css `.revealed` runs as long).
const REVEAL_LIT_MS = 1600;
// How long a place not drawn yet is waited for: a section the app draws when it is told (a page
// just opened, a part read off the window's thread) comes within it; a name never drawn is let go.
const REVEAL_WAIT_MS = 3000;

// The place named `name`: the element of that id, else of that `data-target`, else the tab or
// session of that `data-key` (a tab's key, as the window's rows list it), if it shows.
function revealPlace(name: string): HTMLElement | null {
  const named = CSS.escape(name);
  const node = document.getElementById(name)
    ?? document.querySelector(`[data-target="${named}"]`)
    ?? document.querySelector(`[data-key="${named}"]`);
  return node instanceof HTMLElement && node.getClientRects().length > 0 ? node : null;
}

// `node` brought into view (to the middle of what scrolls it; at once when the person reduces
// motion) and lit; lit again from the start when it is gone to again.
function revealNode(node: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  node.scrollIntoView({ block: "center", inline: "nearest", behavior: still ? "auto" : "smooth" });
  node.classList.remove("revealed");
  void node.offsetWidth;
  node.classList.add("revealed");
  const lit = Number(node.dataset.revealed ?? 0) + 1;
  node.dataset.revealed = String(lit);
  setTimeout(() => {
    if (node.dataset.revealed !== String(lit)) return;
    node.classList.remove("revealed");
    delete node.dataset.revealed;
  }, REVEAL_LIT_MS);
}

// The place named `name` shown, now if it is drawn, else as soon as the page draws it (within
// `REVEAL_WAIT_MS`). Whether it was found at once.
function revealTarget(name: string): boolean {
  const now = revealPlace(name);
  if (now) {
    revealNode(now);
    return true;
  }
  const watch = new MutationObserver(() => {
    const drawn = revealPlace(name);
    if (!drawn) return;
    watch.disconnect();
    revealNode(drawn);
  });
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
  setTimeout(() => watch.disconnect(), REVEAL_WAIT_MS);
  return false;
}
