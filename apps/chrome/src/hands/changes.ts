/**
 * What acting in a tab changed on its page, told against the outline the agent last read whole:
 * a line diff, each change after the line above it, so that of several equal lines (a game's
 * zeros, a list's repeated items) the one that changed is known by its place. A call that moved
 * nothing says so; when much changed, the page is read whole again. The same algorithm and words
 * as the desktop app's pages.
 */

/** Lines of a page's changes at most; past them, the page is read whole. */
const CHANGES = 30

/** The most line pairs the diff compares; past it, the page is read whole. */
const PAIRS = 4_000_000

const HEAD = '### Page changes since you last read it whole (untrusted content)'

/** What a call that changed nothing on the page is told. */
export const UNCHANGED = '### Page: no visible change since the call before'

/** One line of the diff: kept (` `), gone (`-`) or new (`+`). */
export interface Line {
  readonly mark: ' ' | '-' | '+'
  readonly text: string
}

const kept = (text: string): Line => ({ mark: ' ', text })

/** The longest common run of `old` and `next` whole, equal lines matched as soon as they meet,
 *  gone lines before new ones. */
function walk(old: readonly string[], next: readonly string[]): Line[] {
  const n = old.length
  const m = next.length
  const width = m + 1
  // common[i * width + j]: the longest common run of old[i..] and next[j..].
  const common = new Uint32Array((n + 1) * width)
  const at = (i: number, j: number): number => common[i * width + j] ?? 0
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      common[i * width + j] =
        old[i] === next[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const lines: Line[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && old[i] === next[j]) {
      lines.push(kept(old[i] ?? ''))
      i++
      j++
    } else if (j === m || (i < n && at(i + 1, j) >= at(i, j + 1))) {
      lines.push({ mark: '-', text: old[i++] ?? '' })
    } else {
      lines.push({ mark: '+', text: next[j++] ?? '' })
    }
  }
  return lines
}

/** The longest common subsequence's diff; null past `PAIRS`. The lines both outlines begin and
 *  end with are kept as they are (an end whose first line is also one between is shortened, so
 *  the walk between tells what a walk over the whole would). */
export function diffLines(old: readonly string[], next: readonly string[]): Line[] | null {
  if (old.length * next.length > PAIRS) return null
  let head = 0
  while (head < old.length && head < next.length && old[head] === next[head]) head++
  const oldRest = old.slice(head)
  const nextRest = next.slice(head)
  let tail = 0
  while (
    tail < oldRest.length &&
    tail < nextRest.length &&
    oldRest[oldRest.length - 1 - tail] === nextRest[nextRest.length - 1 - tail]
  )
    tail++
  const between = new Set([
    ...oldRest.slice(0, oldRest.length - tail),
    ...nextRest.slice(0, nextRest.length - tail),
  ])
  while (tail > 0 && between.has(oldRest[oldRest.length - tail] ?? '')) tail--
  return [
    ...old.slice(0, head).map(kept),
    ...walk(oldRest.slice(0, oldRest.length - tail), nextRest.slice(0, nextRest.length - tail)),
    ...oldRest.slice(oldRest.length - tail).map(kept),
  ]
}

/** The lines that tell the changes: each change, the kept line above it, a mark over a gap. */
function told(lines: readonly Line[]): string[] {
  const out: string[] = []
  let shown: number | null = null
  lines.forEach((line, at) => {
    if (line.mark === ' ') return
    const before = at - 1
    const above = before >= 0 && lines[before]?.mark === ' ' && shown !== before ? before : null
    const first = above ?? at
    if (shown !== null && shown + 1 < first) out.push('  …')
    if (above !== null) out.push(`  ${lines[above]?.text ?? ''}`)
    out.push(`${line.mark} ${line.text}`)
    shown = at
  })
  return out
}

/** The page's changes from `before` to `after`; null when the page is to be read whole. */
export function changes(before: string, after: string): string | null {
  const lines = diffLines(before.split('\n'), after.split('\n'))
  if (lines === null) return null
  const changed = lines.filter((line) => line.mark !== ' ').length
  if (changed > CHANGES) return null
  if (changed === 0) return `${HEAD}\n(none: it is as you read it)`
  const text = told(lines).join('\n')
  return text.length <= after.length ? `${HEAD}\n${text}` : null
}

/** A tab's page as the agent knows it: as it last read it whole, and as the latest call left it. */
export class Seen {
  private constructor(
    private readonly whole: string,
    private last: string,
  ) {}

  /** The page read whole: what later changes are told against. */
  static read(page: string): Seen {
    return new Seen(page, page)
  }

  /** The same knowledge, apart from this one: what a run of steps gives back after each. */
  copy(): Seen {
    return new Seen(this.whole, this.last)
  }

  /** What the call that left `page` changed; null when the page is to be read whole again. */
  after(page: string): string | null {
    if (this.last === page) return UNCHANGED
    const said = changes(this.whole, page)
    if (said !== null) this.last = page
    return said
  }
}
