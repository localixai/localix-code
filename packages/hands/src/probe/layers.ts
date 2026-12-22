/**
 * What lies over the page now: open dialogs, menus, lists of choices and pop-ups, which pages draw
 * at the end of the document whatever opened them. They are what the page is about while they are
 * up, so an outline tells them first and never cuts them for the page beneath.
 */
import { deep, inside, inViewport, type Loose, topAt, viewOf, visible } from './seen'

const ON_TOP =
  'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"],[role="menu"],[role="listbox"],[role="tooltip"],[popover]'

/** How far down the body what a script put there is looked for. */
const DEPTH = 3

const area = (e: Element): number => {
  const r = e.getBoundingClientRect()
  return inViewport(r) ? r.width * r.height : 0
}

// Whether `e` is drawn over its place in the page: at its middle, it or something in it is on top.
function over(e: Loose): boolean {
  const r = e.getBoundingClientRect()
  if (!inViewport(r) || !visible(e)) return false
  const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2))
  const y = Math.min(innerHeight - 1, Math.max(0, r.top + Math.min(r.height / 2, 40)))
  const top = topAt(document, x, y)
  return !!top && (inside(top, e) || inside(e, top))
}

const floats = (e: Element): boolean => {
  const style = viewOf(e).getComputedStyle(e)
  return /^(fixed|absolute)$/.test(style.position) && Number(style.zIndex) > 0
}

// What a script hung at the end of the body: a box out of the flow, over the page.
function* hung(root: Element, depth: number): Generator<Loose> {
  for (const e of [...root.children].slice(-40)) {
    if (floats(e)) yield e
    else if (depth > 1 && e.childElementCount > 0 && e.childElementCount < 12)
      yield* hung(e, depth - 1)
  }
}

/** What lies over the page, each once, what was opened last first; a bar across the page's edge (a
 *  header that stays) is the page's own. */
export function layers(): Loose[] {
  if (!document.body) return []
  const found = new Set<Loose>()
  for (const e of deep(document.body)) if (e.matches(ON_TOP) && over(e)) found.add(e)
  for (const e of hung(document.body, DEPTH)) {
    const r = e.getBoundingClientRect()
    const bar =
      r.width >= innerWidth * 0.98 && r.height < 200 && (r.top <= 1 || r.bottom >= innerHeight - 1)
    if (!bar && area(e) > 400 && over(e)) found.add(e)
  }
  const all = [...found]
  return all.filter((e) => !all.some((other) => other !== e && inside(e, other))).toReversed()
}
