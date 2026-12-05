/**
 * Where a typed query matches a shown string: the one positional matcher a picker can rank with
 * and `MatchedText` highlights with, so the characters lit are the reason a row ranked.
 *
 * Case folding is per UTF-16 unit and keeps the length: `toLowerCase` on a whole string can
 * change it (`'İ'` becomes two units), which would shift every index after it.
 */

const MATCH_KINDS = ['exact', 'prefix', 'substring', 'subsequence'] as const
type MatchKind = (typeof MATCH_KINDS)[number]

interface PositionalMatch {
  readonly kind: MatchKind
  /** The index in the text of the first matched character. */
  readonly start: number
  /** The indices in the original text of every matched character. */
  readonly positions: ReadonlySet<number>
}

/** A length-keeping case fold: index `i` of the fold is index `i` of the text. */
function foldCase(text: string): string {
  let out = ''
  for (const unit of text.split('')) {
    const lower = unit.toLowerCase()
    out += lower.length === 1 ? lower : (lower[0] ?? unit)
  }
  return out
}

function range(start: number, length: number): Set<number> {
  return new Set(Array.from({ length }, (_, at) => start + at))
}

/** The in-order completion of `needle` from `start`: its positions and last index, or null. */
function completeFrom(
  haystack: string,
  needle: string,
  start: number,
): { positions: Set<number>; end: number } | null {
  const positions = new Set([start])
  let found = 1
  let end = start
  while (found < needle.length && ++end < haystack.length) {
    if (haystack[end] === needle[found]) {
      positions.add(end)
      found += 1
    }
  }
  return found < needle.length ? null : { positions, end }
}

/** The in-order match of `needle` in `haystack` with the shortest span, if any. */
function tightestSubsequence(
  haystack: string,
  needle: string,
): { start: number; positions: Set<number> } | null {
  const first = needle[0] ?? ''
  let best: { start: number; positions: Set<number>; span: number } | null = null
  for (
    let start = haystack.indexOf(first);
    start >= 0;
    start = haystack.indexOf(first, start + 1)
  ) {
    const match = completeFrom(haystack, needle, start)
    // A later start cannot complete when this one could not.
    if (!match) break
    const span = match.end - start
    if (!best || span < best.span) best = { start, positions: match.positions, span }
  }
  return best && { start: best.start, positions: best.positions }
}

/**
 * How `query` matches `text`, ignoring case, best kind first: exact, prefix, substring (the
 * earliest), then subsequence (every query character in order, spaces in the query ignored, the
 * tightest span). Null for a blank query or no match.
 */
function positionalMatch(query: string, text: string): PositionalMatch | null {
  const needle = foldCase(query.trim())
  if (!needle) return null
  const haystack = foldCase(text)
  const at = haystack.indexOf(needle)
  if (at >= 0) {
    const whole = needle.length === haystack.length
    const kind: MatchKind = at > 0 ? 'substring' : whole ? 'exact' : 'prefix'
    return { kind, start: at, positions: range(at, needle.length) }
  }
  const compact = needle.replace(/\s+/g, '')
  if (!compact) return null
  const span = tightestSubsequence(haystack, compact)
  return span ? { kind: 'subsequence', start: span.start, positions: span.positions } : null
}

/** The matched indices of `query` in `text`, or null: the highlight's view of the match. */
export function matchPositions(query: string, text: string): ReadonlySet<number> | null {
  return positionalMatch(query, text)?.positions ?? null
}
