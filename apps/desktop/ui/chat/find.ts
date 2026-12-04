//! Find in the chat: the query of the window's find row matched in the words a person reads in
//! the conversation, case ignored, as words and never as a pattern. Every match is lit and the
//! one shown above them, by highlights over ranges: no node of the chat is added, wrapped or
//! changed, so React's tree stays its own. A match may run across the parts of one line (bold,
//! code, a link). As the conversation grows the count follows and the match shown stays the one
//! it was.

/** At most this many matches are lit (the row then says "1,000+", page/find.js). */
export const FOUND_MOST = 1000

/** Which match is shown (`at`, -1 for none) of how many. */
export interface Found {
  readonly at: number
  readonly of: number
}

/** The page's highlights by name: the chat's sheet gives each its look. */
export interface Lights {
  set(name: string, ranges: readonly Range[]): void
  clear(name: string): void
}

const LIT = 'localix-code-find'
const SHOWN = 'localix-code-find-shown'
const SHOW_TEXT = 4
const NONE: Found = { at: -1, of: 0 }
// Range's own names for comparing where two ranges start and end.
const START_TO_START = 0
const END_TO_END = 2
// Text a person never reads as the chat's words: a field typed in, a style, a script.
const UNREAD = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'INPUT'])

const isText = (node: Node): node is Text => node.nodeType === 3

/** Whether `text` is read: not in a field, a sheet, or anything hidden from the person. */
function read(text: Text): boolean {
  for (let node = text.parentElement; node; node = node.parentElement) {
    if (UNREAD.has(node.tagName) || node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return false
  }
  return true
}

/** The matches of `query` in what `root` shows, in the order they are read, at most `most`. */
export function matchesIn(root: Element, query: string, most = FOUND_MOST): Range[] {
  const sought = query.toLocaleLowerCase()
  const document = root.ownerDocument
  if (!sought) return []
  // The text read, joined, and where each node of it begins: a match may cross nodes.
  const nodes: Text[] = []
  const starts: number[] = []
  let whole = ''
  const walker = document.createTreeWalker(root, SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isText(node) || !node.data || !read(node)) continue
    nodes.push(node)
    starts.push(whole.length)
    whole += node.data
  }
  // Where offset `at` of the joined text lies: its node and the offset in it. A match's end
  // goes to the node it ends in, never to the start of the next.
  let cursor = 0
  const point = (at: number, end: boolean): [Text, number] => {
    while (cursor + 1 < nodes.length && (end ? starts[cursor + 1]! < at : starts[cursor + 1]! <= at)) cursor++
    return [nodes[cursor]!, at - starts[cursor]!]
  }
  const lower = whole.toLocaleLowerCase()
  const found: Range[] = []
  for (let at = lower.indexOf(sought); at >= 0 && found.length < most; at = lower.indexOf(sought, at + sought.length)) {
    const range = document.createRange()
    const [startNode, startAt] = point(at, false)
    range.setStart(startNode, startAt)
    const [endNode, endAt] = point(at + sought.length, true)
    range.setEnd(endNode, endAt)
    found.push(range)
  }
  return found
}

/** The page's own highlights, where the engine has them; none in an engine without. */
export function pageLights(window: Window & typeof globalThis): Lights | null {
  const registry = typeof window.CSS === 'object' ? window.CSS.highlights : undefined
  const Lit = window.Highlight
  if (!registry || typeof Lit !== 'function') return null
  return {
    set: (name, ranges) => void registry.set(name, new Lit(...ranges)),
    clear: (name) => void registry.delete(name),
  }
}

/** Whether `a` and `b` cover the same words. */
function same(a: Range, b: Range): boolean {
  return a.compareBoundaryPoints(START_TO_START, b) === 0 && a.compareBoundaryPoints(END_TO_END, b) === 0
}

/** The find of one chat: its query, its matches, the one shown. */
export class ChatFind {
  private query = ''
  private matches: Range[] = []
  private shown = -1

  /** The words of what `area` gives now found (the conversation, else nothing), lit through
   *  `lights` (none: nothing is lit), the match shown handed to `bring`, which scrolls it into
   *  view. */
  constructor(
    private readonly area: () => Element | null,
    private readonly lights: Lights | null,
    private readonly bring: (range: Range) => void,
  ) {}

  /** A step of the row: a new query `typing` (its first match shown), or the next match, the
   *  previous one going `back`, round at either end. */
  step(query: string, back: boolean, typing: boolean): Found {
    if (typing || query !== this.query) {
      this.query = query
      this.matches = this.within(query)
      this.shown = this.matches.length ? 0 : -1
    } else if (this.matches.length) {
      const count = this.matches.length
      this.shown = (this.shown + (back ? count - 1 : 1)) % count
    }
    this.light()
    const range = this.matches[this.shown]
    if (range) this.bring(range)
    return this.found()
  }

  /** The chat changed under the query: its matches again, the one shown kept where it still is,
   *  else the first. Nothing is scrolled: the person reads where they were. */
  again(): Found {
    if (!this.query) return NONE
    const was = this.matches[this.shown]
    this.matches = this.within(this.query)
    const kept = was ? this.matches.findIndex((range) => same(range, was)) : -1
    this.shown = kept >= 0 ? kept : this.matches.length ? 0 : -1
    this.light()
    return this.found()
  }

  /** The row closed: every mark gone, the query forgotten. */
  clear(): void {
    this.query = ''
    this.matches = []
    this.shown = -1
    this.light()
  }

  private within(query: string): Range[] {
    const area = this.area()
    return area ? matchesIn(area, query) : []
  }

  private found(): Found {
    return this.matches.length ? { at: this.shown, of: this.matches.length } : NONE
  }

  private light(): void {
    if (!this.lights) return
    const shown = this.matches[this.shown]
    if (!this.matches.length || !shown) {
      this.lights.clear(LIT)
      this.lights.clear(SHOWN)
      return
    }
    this.lights.set(LIT, this.matches)
    this.lights.set(SHOWN, [shown])
  }
}
