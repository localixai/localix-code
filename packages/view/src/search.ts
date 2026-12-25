/**
 * The one search's rules, for every client's finder (the web's palette): how well a text answers
 * what was typed and which of its letters did, the entries that answer best first, and the list in
 * sections by scope. Every word typed must be found; a word found whole beats one found as
 * scattered letters, at the start of the text or of a word beats inside one, and an earlier place
 * beats a later one. The ranges are what a row marks.
 */

export type Range = readonly [number, number]
export interface Matched {
  readonly score: number
  readonly ranges: readonly Range[]
}

const BREAK = /[\s/\\._\-:·—(]/

/** Whether a word starts at `at`: after a break, or a capital after a small letter. */
function boundary(text: string, at: number): boolean {
  if (at === 0) return true
  const before = text.charAt(at - 1)
  const here = text.charAt(at)
  return BREAK.test(before) || (before === before.toLowerCase() && here !== here.toLowerCase())
}

/** Whether the letters of `typed` from `i` on stand in order in `lower` at or after `from`. */
function follows(lower: string, typed: string, i: number, from: number): boolean {
  let start = from
  for (let k = i; k < typed.length; k++) {
    const at = lower.indexOf(typed.charAt(k), start)
    if (at < 0) return false
    start = at + 1
  }
  return true
}

/** Where letter `i` of `typed` goes, at or after `from`: the first word start that leaves the
 * letters after it findable, else the first place it stands; -1 when it is not there. */
function next(at: { text: string; lower: string; typed: string }, i: number, from: number) {
  const { text, lower, typed } = at
  const letter = typed.charAt(i)
  const first = lower.indexOf(letter, from)
  for (let place = first; place >= 0; place = lower.indexOf(letter, place + 1)) {
    if (boundary(text, place) && follows(lower, typed, i + 1, place + 1)) return place
  }
  return first
}

/** `typed` found whole in `text`, at its best place. */
function whole(text: string, lower: string, typed: string): Matched | null {
  let best: Matched | null = null
  for (let at = lower.indexOf(typed); at >= 0; at = lower.indexOf(typed, at + 1)) {
    const start = at === 0 ? 40 : boundary(text, at) ? 25 : 0
    const score = 100 + start - Math.min(at, 30)
    if (best === null || score > best.score) best = { score, ranges: [[at, at + typed.length]] }
  }
  return best
}

/** `typed` as scattered letters: each after the last, on a word's start where one leaves room
 * for the letters after it, a letter on a word's start worth more. */
function scattered(text: string, lower: string, typed: string): Matched | null {
  const ranges: [number, number][] = []
  let score = 0
  let from = 0
  for (let i = 0; i < typed.length; i++) {
    const at = next({ text, lower, typed }, i, from)
    if (at < 0) return null
    const last = ranges.at(-1)
    if (last !== undefined && last[1] === at) last[1] = at + 1
    else ranges.push([at, at + 1])
    score += boundary(text, at) ? 8 : 1
    from = at + 1
  }
  return { score: score - ranges.length * 2, ranges }
}

/**
 * `text` in small letters to find in, each at its own place: of a letter whose small form is
 * longer (İ), as much as it had room for, so a place found is that place in `text` too. `lower` is
 * the small form taken, where a finder has its own.
 */
export function foldCase(
  text: string,
  lower: (text: string) => string = (part) => part.toLowerCase(),
): string {
  const small = lower(text)
  if (small.length === text.length) return small
  return Array.from(text, (letter) => lower(letter).slice(0, letter.length)).join('')
}

const wordsOf = (query: string): string[] => foldCase(query).split(/\s+/).filter(Boolean)

function merged(ranges: readonly Range[]): Range[] {
  const out: [number, number][] = []
  for (const [from, to] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

/** How well `text` answers `query`, or null when a word of it is not there. */
export function match(query: string, text: string): Matched | null {
  const words = wordsOf(query)
  if (words.length === 0) return { score: 0, ranges: [] }
  const lower = foldCase(text)
  let score = 0
  const ranges: Range[] = []
  for (const typed of words) {
    const hit = whole(text, lower, typed) ?? scattered(text, lower, typed)
    if (hit === null) return null
    score += hit.score
    ranges.push(...hit.ranges)
  }
  return { score, ranges: merged(ranges) }
}

/** Whether every word of `query` stands whole in `text`, in any case. */
export function contains(query: string, text: string): boolean {
  const lower = foldCase(text)
  return wordsOf(query).every((typed) => lower.includes(typed))
}

/** What a finder lists: its own id, the scope it is in, its title and a quieter detail. */
export interface Findable<S extends string = string> {
  readonly id: string
  readonly scope: S
  readonly title: string
  readonly detail: string
}

export type Found<E> = E & { readonly score: number; readonly ranges: readonly Range[] }

/** The entries that answer `query`, best first; on a tie, the list's own order. The detail (a
 * folder) answers only with whole words, scattered letters would find nearly anything in it; and so
 *  does the title behind it, as a path is typed. */
export function rank<E extends Findable>(all: readonly E[], query: string): Found<E>[] {
  const hits: { readonly entry: Found<E>; readonly at: number }[] = []
  for (const [at, entry] of all.entries()) {
    const hit = match(query, entry.title)
    if (hit !== null) hits.push({ entry: { ...entry, score: hit.score, ranges: hit.ranges }, at })
    else if (contains(query, `${entry.title} ${entry.detail}/${entry.title}`)) {
      hits.push({ entry: { ...entry, score: 20, ranges: [] }, at })
    }
  }
  return hits
    .toSorted((a, b) => b.entry.score - a.entry.score || a.at - b.at)
    .map((hit) => hit.entry)
}

/** How many of `found` each scope holds, and all of them. */
export function counted<S extends string>(
  found: readonly Findable<S>[],
  scopes: readonly S[],
): Record<S | 'All', number> {
  const out = Object.fromEntries([['All', found.length], ...scopes.map((one) => [one, 0])])
  for (const entry of found) out[entry.scope] = (out[entry.scope] ?? 0) + 1
  return out as Record<S | 'All', number>
}

export interface Section<E> {
  readonly title: string
  readonly entries: readonly E[]
}

/** A few of each scope under All; a scope alone lists more. */
const EACH = 4
const SCOPED = 12

/** What was found, laid out: the best on its own (Top Hit), then the rest by scope, a few of
 * each; in one scope, more of it alone. No section is empty; the order is the keyboard's. */
export function laidOut<S extends string, E extends Findable<S>>(
  found: readonly E[],
  scope: S | 'All',
  scopes: readonly S[],
): Section<E>[] {
  if (scope !== 'All') {
    const own = found.filter((entry) => entry.scope === scope).slice(0, SCOPED)
    return own.length === 0 ? [] : [{ title: scope, entries: own }]
  }
  const [top, ...rest] = found
  if (top === undefined) return []
  const by = scopes.map((one) => ({
    title: one,
    entries: rest.filter((entry) => entry.scope === one).slice(0, EACH),
  }))
  return [{ title: 'Top Hit', entries: [top] }, ...by].filter((laid) => laid.entries.length > 0)
}
