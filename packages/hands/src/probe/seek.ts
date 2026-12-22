/**
 * A text brought into sight: found among what the page holds, or, where a list keeps only the rows
 * near its own scroll (or a page brings more as its end nears), by scrolling on until it is
 * drawn. What is in the page but folded away is said to be, since scrolling never shows it.
 */
import { nameOf } from './names'
import { SELECTOR } from './roles'
import { epoch, nodeOf } from './refind'
import { pageOf, panes } from './scroll'
import { deep, inViewport, type Loose, UNSEEN, visible } from './seen'
import { drawn, pause } from './target'

export interface SeekArgs {
  readonly text: string
  /** An element in the pane to look through; none: the page and its panes. */
  readonly ref?: string
  readonly epoch?: string
}

/** What a look came to: in sight, there but folded away, nowhere, or not yet when the time ran out;
 *  and the screens gone by. */
export interface Sought {
  readonly found: 'here' | 'folded' | 'none' | 'late'
  readonly screens: number
}

/** The longest a text is looked for, and the longest an end that may bring more is waited at. */
const MOST_MS = 15_000
const END_MS = 600

const plain = (text: string): string =>
  text.replace(UNSEEN, '').replace(/\s+/g, ' ').trim().toLowerCase()

const SKIPPED = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD)$/

// The words an element says itself, or, for a control, what it is called.
const says = (e: Loose, wanted: string): boolean => {
  let own = ''
  for (const n of e.childNodes) if (n.nodeType === 3) own += n.textContent ?? ''
  if (plain(own).includes(wanted)) return true
  return e.matches(SELECTOR) && plain(nameOf(e)).includes(wanted)
}

// Whether `e` holds the words broken over a few elements of it (`<b>Order</b> 10237`).
const holds = (e: Loose, wanted: string): boolean =>
  e.childElementCount > 0 && e.childElementCount < 12 && plain(e.textContent ?? '').includes(wanted)

// The innermost elements under `root` that say it: one in sight before one that is folded away.
// Words broken over several elements are found by the smallest that holds them all.
function look(wanted: string, root: Element): { shown: Loose | null; folded: boolean } {
  let folded = false
  let holding: Loose | null = null
  for (const e of deep(root)) {
    if (SKIPPED.test(e.tagName)) continue
    if (says(e, wanted)) {
      if (visible(e) && e.getClientRects().length > 0) return { shown: e, folded }
      folded = true
    } else if (holds(e, wanted)) holding = e
  }
  if (!holding) return { shown: null, folded }
  const shown = visible(holding) && plain(holding.innerText ?? '').includes(wanted)
  return { shown: shown ? holding : null, folded: folded || !shown }
}

async function show(e: Loose): Promise<void> {
  if (!inViewport(e.getBoundingClientRect()) || e.getBoundingClientRect().bottom > innerHeight)
    e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  await drawn()
}

/** `pane` scrolled a screen on, less a line or two to go on from. Whether it moved. */
async function on(pane: Element): Promise<boolean> {
  const was = pane.scrollTop
  pane.scrollTo({ top: was + pane.clientHeight * 0.85, behavior: 'instant' })
  await drawn()
  return Math.abs(pane.scrollTop - was) >= 2
}

// Through `pane` from its top, a screen at a time, until the text is drawn or it ends; an end is
// waited at a moment, since a page may bring more to it.
async function through(
  pane: Element,
  wanted: string,
  until: number,
): Promise<{ e: Loose | null; screens: number }> {
  const was = pane.scrollTop
  let screens = 0
  pane.scrollTo({ top: 0, behavior: 'instant' })
  await drawn()
  while (performance.now() < until) {
    const { shown } = look(wanted, pane)
    if (shown) return { e: shown, screens }
    let moved = await on(pane)
    for (let waited = 0; !moved && waited < END_MS; waited += 150) {
      await pause(150)
      moved = await on(pane)
    }
    if (!moved) break
    screens++
  }
  pane.scrollTo({ top: was, behavior: 'instant' })
  return { e: null, screens }
}

export async function seek(args: SeekArgs): Promise<Sought> {
  const wanted = plain(args.text)
  if (wanted === '') throw new Error('nothing to find: name the words')
  if (!document.body) return { found: 'none', screens: 0 }
  const first = look(wanted, document.body)
  if (first.shown) {
    await show(first.shown)
    return { found: 'here', screens: 0 }
  }
  const until = performance.now() + MOST_MS
  const e = args.ref !== undefined && args.epoch === epoch() ? nodeOf(args.ref) : undefined
  const all = panes(true)
  const within = e ? all.filter((pane) => pane === e || pane.contains(e) || e.contains(pane)) : []
  const page = pageOf()
  // A list with a scroll of its own first: a row it has not drawn is in no other place.
  const ways =
    within.length > 0 ? within : [...new Set([...all.filter((one) => one !== page), page])]
  let screens = 0
  for (const pane of ways) {
    const gone = await through(pane, wanted, until)
    screens += gone.screens
    if (gone.e) {
      await show(gone.e)
      return { found: 'here', screens }
    }
  }
  if (first.folded) return { found: 'folded', screens }
  return { found: performance.now() < until ? 'none' : 'late', screens }
}
