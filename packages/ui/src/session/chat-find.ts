/**
 * Find in the chat: the query of the find row matched in the words a person reads in the
 * conversation, case ignored unless asked, as words and never as a pattern. Every match is lit and
 * the one shown above them, by highlights over ranges: no node of the chat is added, wrapped or
 * changed, so React's tree stays its own. A match may run across the parts of one line (bold, code,
 * a link). As the conversation grows the count follows and the match shown stays the one it was.
 */

import { foldCase } from '@localix-code/view/search'

/** At most this many matches are lit. */
const FOUND_MOST = 1000

/** Which match is shown (`at`, -1 for none) of how many. */
export interface Found {
  readonly at: number
  readonly of: number
}

/** The page's highlights by name: the sheet gives each its look (`::highlight`). */
export interface Lights {
  readonly set: (name: string, ranges: readonly Range[]) => void
  readonly clear: (name: string) => void
}

const LIT = 'lx-find'
const SHOWN = 'lx-find-shown'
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
    const hidden = node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true'
    if (UNREAD.has(node.tagName) || hidden) return false
  }
  return true
}

/** The text `root` shows, joined, with each of its nodes and where it begins. */
function textOf(root: Element) {
  const nodes: Text[] = []
  const starts: number[] = []
  let whole = ''
  const walker = root.ownerDocument.createTreeWalker(root, SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isText(node) || node.data === '' || !read(node)) continue
    nodes.push(node)
    starts.push(whole.length)
    whole += node.data
  }
  return { nodes, starts, whole }
}

/** The matches of `query` in what `root` shows, in the order they are read, at most `most`. */
function matchesIn(root: Element, query: string, matchCase = false): Range[] {
  const fold = (text: string) =>
    matchCase ? text : foldCase(text, (part) => part.toLocaleLowerCase())
  const sought = fold(query)
  if (sought === '') return []
  const { nodes, starts, whole } = textOf(root)
  // Where offset `at` of the joined text lies: its node and the offset in it. A match's end goes
  // to the node it ends in, never to the start of the next.
  let cursor = 0
  const point = (at: number, end: boolean): [Text, number] | null => {
    const past = (next: number) => (end ? next < at : next <= at)
    while (cursor + 1 < nodes.length && past(starts[cursor + 1] ?? Infinity)) cursor += 1
    const node = nodes[cursor]
    return node === undefined ? null : [node, at - (starts[cursor] ?? 0)]
  }
  const lower = fold(whole)
  const found: Range[] = []
  for (let at = lower.indexOf(sought); at >= 0 && found.length < FOUND_MOST;) {
    const start = point(at, false)
    const end = point(at + sought.length, true)
    if (start === null || end === null) break
    const range = root.ownerDocument.createRange()
    range.setStart(...start)
    range.setEnd(...end)
    found.push(range)
    at = lower.indexOf(sought, at + sought.length)
  }
  return found
}

/** The page's own highlights, where the engine has them; none in an engine without. */
export function pageLights(view: Window & typeof globalThis): Lights | null {
  const registry = typeof view.CSS === 'object' ? view.CSS.highlights : undefined
  const Lit = view.Highlight
  if (registry === undefined || typeof Lit !== 'function') return null
  return {
    set: (name, ranges) => void registry.set(name, new Lit(...ranges)),
    clear: (name) => void registry.delete(name),
  }
}

/** Whether `a` and `b` cover the same words. */
const same = (a: Range, b: Range): boolean =>
  a.compareBoundaryPoints(START_TO_START, b) === 0 && a.compareBoundaryPoints(END_TO_END, b) === 0

/** The find of one chat: its query, its matches, the one shown. */
export class ChatFind {
  private query = ''
  private matchCase = false
  private matches: Range[] = []
  private shown = -1

  /**
   * The words of what `area` gives now found (the conversation, else nothing), lit through
   * `lights` (none: nothing is lit), the match shown handed to `bring`, which scrolls it in view.
   */
  constructor(
    private readonly area: () => Element | null,
    private readonly lights: Lights | null,
    private readonly bring: (range: Range) => void,
  ) {}

  /** A new query (its first match shown), or `null` for the next match, the previous going
   * `back`, round at either end. */
  step(query: { text: string; matchCase: boolean } | null, back = false): Found {
    if (query !== null) {
      this.query = query.text
      this.matchCase = query.matchCase
      this.matches = this.within()
      this.shown = this.matches.length > 0 ? 0 : -1
    } else if (this.matches.length > 0) {
      const count = this.matches.length
      this.shown = (this.shown + (back ? count - 1 : 1)) % count
    }
    this.light()
    const range = this.matches[this.shown]
    if (range !== undefined) this.bring(range)
    return this.found()
  }

  /** The chat changed under the query: its matches again, the one shown kept where it still is,
   * else the first. Nothing is scrolled: the person reads where they were. */
  again(): Found {
    if (this.query === '') return NONE
    const was = this.matches[this.shown]
    this.matches = this.within()
    const kept = was === undefined ? -1 : this.matches.findIndex((range) => same(range, was))
    this.shown = kept >= 0 ? kept : this.matches.length > 0 ? 0 : -1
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

  private within(): Range[] {
    const area = this.area()
    return area === null ? [] : matchesIn(area, this.query, this.matchCase)
  }

  private found(): Found {
    return this.matches.length > 0 ? { at: this.shown, of: this.matches.length } : NONE
  }

  private light(): void {
    if (this.lights === null) return
    const shown = this.matches[this.shown]
    if (shown === undefined) {
      this.lights.clear(LIT)
      this.lights.clear(SHOWN)
      return
    }
    this.lights.set(LIT, this.matches)
    this.lights.set(SHOWN, [shown])
  }
}
