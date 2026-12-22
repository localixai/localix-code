/**
 * The words an outline shows of an element: its own; a whole sentence where nothing in it is more
 * than a way of writing or a link, the links standing in it with their refs; a table row's cells
 * side by side; and what lies directly under an element as a person sees it, through a
 * component's tree and its slots.
 */
import { labelOf } from './names'
import { refOf } from './refind'
import { SELECTOR } from './roles'
import { isElement, type Loose, shadowOf, UNSEEN, visible } from './seen'

const tidy = (text: string): string => text.replace(UNSEEN, '').replace(/\s+/g, ' ').trim()

// Separators alone ("|", "( )") say nothing.
const worded = (text: string): string => (/[\p{L}\p{N}]/u.test(text) ? text : '')

/** What is shown directly under `e`: its component's tree when it has one, what a slot was given,
 *  else its own children. */
export function under(e: Element): readonly Loose[] {
  const tree = shadowOf(e)
  if (tree) return [...tree.children]
  if (e.tagName === 'SLOT') {
    const given = (e as HTMLSlotElement).assignedElements()
    if (given.length > 0) return given
  }
  return [...e.children]
}

const textIn = (nodes: Iterable<Node>): string => {
  let text = ''
  for (const n of nodes) if (n.nodeType === 3) text += ` ${n.textContent ?? ''}`
  return worded(tidy(text))
}

/** An element's own words: none for a component's host, whose words its slots show. */
export function ownText(e: Element): string {
  if (shadowOf(e)) return ''
  if (e.tagName === 'SLOT') {
    const given = (e as HTMLSlotElement).assignedNodes()
    if (given.length > 0) return textIn(given)
  }
  return textIn(e.childNodes)
}

// What only says how words are written: a sentence with these in it is still one sentence.
const WRITTEN =
  /^(B|I|EM|STRONG|SPAN|CODE|SMALL|SUP|SUB|MARK|TIME|ABBR|BR|WBR|U|S|DEL|INS|KBD|SAMP|VAR|FONT|CITE|Q|BDI|BDO|DATA|DFN|CENTER|P|DIV)$/

// Of those, the ones that stand on a line of their own.
const BLOCK = /^(P|DIV|CENTER)$/

// What is drawn beside the words and says none.
const SILENT = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|SVG|LINK|META)$/i

/** A run of words being gathered: its parts, and the links among them. */
interface Run {
  readonly parts: string[]
  readonly links: Element[]
}

// A link that is a line of its own: one around a heading, a paragraph or a control, or one whose
// words stand on several lines (a card).
const standsAlone = (link: Loose): boolean =>
  link.querySelector('h1,h2,h3,h4,h5,h6,button,input,p,ul,table') !== null ||
  (link.innerText ?? '').trim().includes('\n')

// A link among the words, as `<its words> [ref=e12]`; false for one that is a line of its own.
function gatherLink(link: Loose, run: Run): boolean {
  if (!visible(link)) return true
  const name = labelOf(link)
  if (name === '' || standsAlone(link)) return false
  run.parts.push(` <${name}> [ref=${refOf(link)}]`)
  run.links.push(link)
  return true
}

// What is said by an element among the words, that is no way of writing them.
const SAYS: { readonly [tag: string]: ((e: Loose) => string) | undefined } = {
  BR: () => ' ',
  IMG: (e) => ` ${e.getAttribute('alt') ?? ''} `,
}

// One element among the words; false when it is more than words and links.
function gatherOne(e: Loose, run: Run): boolean {
  if (SILENT.test(e.tagName)) return true
  if (e.matches('a[href]')) return gatherLink(e, run)
  const says = SAYS[e.tagName]
  if (says) {
    run.parts.push(says(e))
    return true
  }
  if (!WRITTEN.test(e.tagName) || e.matches(SELECTOR)) return false
  const whole = !visible(e) || gather(e, run)
  if (BLOCK.test(e.tagName)) run.parts.push(' ')
  return whole
}

// The words under `e` as they read, with the links in them. False when something there is more
// than words and links, which then has lines of its own.
function gather(e: Element, run: Run): boolean {
  if (shadowOf(e)) return false
  for (const n of e.childNodes) {
    if (n.nodeType === 3) run.parts.push(n.textContent ?? '')
    if (isElement(n) && !gatherOne(n, run)) return false
  }
  return true
}

const MOST_LINKS = 14

/** The words under `e` with the links among them, in one line, and those links; null when more is
 *  there. */
function inline(e: Element): { readonly text: string; readonly links: readonly Element[] } | null {
  const run: Run = { parts: [], links: [] }
  if (!gather(e, run) || run.links.length > MOST_LINKS) return null
  const text = tidy(run.parts.join(''))
    .replace(/ ([,.;:)!?])/g, '$1')
    .replace(/([(]) /g, '$1')
  return { text, links: run.links }
}

/** A sentence whole, where `e` holds words of its own and nothing in it but ways of writing them
 *  and links; '' otherwise. */
export function sentence(e: Loose): string {
  if (e.childElementCount === 0 || e.childElementCount > 60) return ''
  let own = false
  for (const n of e.childNodes) own ||= n.nodeType === 3 && /\S/.test(n.textContent ?? '')
  // Blocks under an element that says nothing itself are lines of their own.
  if (!own || e.querySelector('p,div,ul,ol,table,center')) return ''
  return worded(inline(e)?.text ?? '')
}

// The words of a cell that holds more than words and links: those that are no control's, since
// the controls have lines of their own.
function around(cell: Loose): string {
  const parts: string[] = []
  const walk = (n: Node): void => {
    if (n.nodeType === 3) parts.push(n.textContent ?? '')
    else if (isElement(n) && !n.matches(SELECTOR) && !SILENT.test(n.tagName))
      for (const child of n.childNodes) walk(child)
  }
  walk(cell)
  return worded(tidy(parts.join(' ')))
}

const CELLS = [
  'td',
  'th',
  '[role="cell"]',
  '[role="gridcell"]',
  '[role="columnheader"]',
  '[role="rowheader"]',
]
  .map((cell) => `:scope > ${cell}`)
  .join(',')

/** A table's row in one line, whether its line tells all there is in it, and the links it tells. */
export interface Row {
  readonly text: string
  readonly whole: boolean
  readonly links: readonly Element[]
}

/** A table's row, its cells side by side; null for an element that is no row, or one a page only
 *  lays things out with (headings, tables or long text in its cells). */
export function rowOf(e: Loose): Row | null {
  if (e.tagName !== 'TR' && e.getAttribute('role') !== 'row') return null
  const cells = [...e.querySelectorAll<Loose>(CELLS)]
  if (cells.length < 2 || e.querySelector('table,h1,h2,h3,ul,ol,form,[role="gridcell"] button'))
    return null
  const read = cells.map((cell) => inline(cell) ?? { text: around(cell), links: null })
  if (read.some(({ text }) => text.length > 400)) return null
  return {
    text: read
      .map(({ text }) => text)
      .filter((text) => worded(text) !== '')
      .join(' | '),
    whole: read.every(({ links }) => links !== null),
    links: read.flatMap(({ links }) => links ?? []),
  }
}
