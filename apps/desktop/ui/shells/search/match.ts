//! How well a text answers what was typed, and which of its letters did: one matcher for the
//! window's search. Every word typed must be found; a word found whole beats one found as
//! scattered letters, at the start of the text or of a word beats inside one, and an earlier
//! place beats a later one. The ranges are what the row marks.

export type Range = readonly [number, number]
export interface Matched { readonly score: number; readonly ranges: readonly Range[] }

const boundary = (text: string, at: number) => {
  if (at === 0) return true
  const before = text[at - 1]!
  const here = text[at]!
  return /[\s/\\._\-:·—(]/.test(before) || (before === before.toLowerCase() && here !== here.toLowerCase())
}

/** One word in `text` (both lower case in `lower`): whole first, else its letters in order. */
function word(text: string, lower: string, typed: string): Matched | null {
  let best: Matched | null = null
  for (let at = lower.indexOf(typed); at >= 0; at = lower.indexOf(typed, at + 1)) {
    const score = 100 + (at === 0 ? 40 : boundary(text, at) ? 25 : 0) - Math.min(at, 30)
    if (!best || score > best.score) best = { score, ranges: [[at, at + typed.length]] }
  }
  if (best) return best
  // Scattered: each letter after the last, on a word's start when one still leaves room for the
  // letters after it, a letter on a word's start worth more.
  const ranges: [number, number][] = []
  let score = 0
  let from = 0
  for (let i = 0; i < typed.length; i++) {
    const at = next(text, lower, typed, i, from)
    if (at < 0) return null
    const last = ranges[ranges.length - 1]
    if (last && last[1] === at) last[1] = at + 1
    else ranges.push([at, at + 1])
    score += boundary(text, at) ? 8 : 1
    from = at + 1
  }
  return { score: score - ranges.length * 2, ranges }
}

/** Where letter `i` of `typed` goes, at or after `from`: the first word start that leaves the
 *  letters after it findable, else the first place it stands; -1 when it is not there. */
function next(text: string, lower: string, typed: string, i: number, from: number): number {
  const first = lower.indexOf(typed[i]!, from)
  for (let at = first; at >= 0; at = lower.indexOf(typed[i]!, at + 1)) {
    if (boundary(text, at) && follows(lower, typed, i + 1, at + 1)) return at
  }
  return first
}

/** Whether the letters of `typed` from `i` on stand in order in `lower` at or after `from`. */
function follows(lower: string, typed: string, i: number, from: number): boolean {
  for (let k = i; k < typed.length; k++) {
    const at = lower.indexOf(typed[k]!, from)
    if (at < 0) return false
    from = at + 1
  }
  return true
}

/** Whether every word of `query` stands whole in `text`, in any case. */
export function contains(query: string, text: string): boolean {
  const lower = text.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((typed) => lower.includes(typed))
}

/** How well `text` answers `query`, or null when a word of it is not there. */
export function match(query: string, text: string): Matched | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return { score: 0, ranges: [] }
  const lower = text.toLowerCase()
  let score = 0
  const ranges: Range[] = []
  for (const typed of words) {
    const found = word(text, lower, typed)
    if (!found) return null
    score += found.score
    ranges.push(...found.ranges)
  }
  return { score, ranges: merged(ranges) }
}

function merged(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const [from, to] of sorted) {
    const last = out[out.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}
