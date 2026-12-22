/**
 * The unified diff (git's form) that turns one text into another, line by line, by the shortest
 * edit script (Myers' greedy diff, O((N+M)·D)): what a host shows of a change it only has the two
 * texts of. A last line without its newline is a line of its own kind, so a change of the final
 * newline shows as git shows it. Past `MOST_EDITS` differences the old text is taken away whole
 * and the new one added whole: still a true patch, read at once.
 */

interface Token {
  readonly text: string
  readonly bare: boolean
}

type Op = ' ' | '-' | '+'

type Edit = { readonly op: Op; readonly token: Token }

/** The differences past which a diff is the whole old text out and the whole new one in. */
export const MOST_EDITS = 4000

function tokens(text: string): Token[] {
  if (text.length === 0) return []
  const eol = text.endsWith('\n')
  const lines = (eol ? text.slice(0, -1) : text).split('\n')
  return lines.map((line, index) => ({ text: line, bare: !eol && index === lines.length - 1 }))
}

const same = (a: Token | undefined, b: Token | undefined) =>
  a !== undefined && b !== undefined && a.text === b.text && a.bare === b.bare

/** Whether diagonal `k` of `d` differences is reached from the one above (an insertion). */
const isDown = (reach: Int32Array, offset: number, k: number, d: number) =>
  k === -d || (k !== d && (reach[offset + k - 1] ?? 0) < (reach[offset + k + 1] ?? 0))

/** How far the lines in common run from `x` and `y` on. */
function slide(from: readonly Token[], to: readonly Token[], x: number, y: number): number {
  let run = 0
  while (x + run < from.length && y + run < to.length && same(from[x + run], to[y + run])) run += 1
  return run
}

/**
 * The furthest x reached on each diagonal k, for every number of differences d tried: of each
 * only the diagonals -d-1 to d+1, all the walk back reads, so diagonal k is at d + 1 + k.
 */
function frontiers(from: readonly Token[], to: readonly Token[]): Int32Array[] | null {
  const offset = from.length + to.length + 1
  const reach = new Int32Array(2 * offset + 1)
  const kept: Int32Array[] = []
  for (let d = 0; d <= from.length + to.length; d += 1) {
    if (d > MOST_EDITS) return null
    kept.push(reach.slice(offset - d - 1, offset + d + 2))
    for (let k = -d; k <= d; k += 2) {
      const start = isDown(reach, offset, k, d)
        ? (reach[offset + k + 1] ?? 0)
        : (reach[offset + k - 1] ?? 0) + 1
      const x = start + slide(from, to, start, start - k)
      reach[offset + k] = x
      if (x >= from.length && x - k >= to.length) return kept
    }
  }
  return kept
}

/** The shortest edit script from `from` to `to`, walked back along the kept frontiers. */
function edits(from: readonly Token[], to: readonly Token[]): Edit[] {
  const kept = frontiers(from, to)
  if (kept === null) {
    return [
      ...from.map((token) => ({ op: '-' as const, token })),
      ...to.map((token) => ({ op: '+' as const, token })),
    ]
  }
  const out: Edit[] = []
  let [x, y] = [from.length, to.length]
  for (let d = kept.length - 1; d >= 0; d -= 1) {
    const reach = kept[d] ?? new Int32Array(0)
    const k = x - y
    const down = isDown(reach, d + 1, k, d)
    const before = down ? k + 1 : k - 1
    const startX = reach[d + 1 + before] ?? 0
    const startY = startX - before
    while (x > startX && y > startY) {
      ;[x, y] = [x - 1, y - 1]
      out.push({ op: ' ', token: from[x] as Token })
    }
    if (d > 0) {
      if (down) out.push({ op: '+', token: to[startY] as Token })
      else out.push({ op: '-', token: from[startX] as Token })
    }
    ;[x, y] = [startX, startY]
  }
  return out.toReversed()
}

/** Index ranges of `edits` to print as hunks, with `context` lines around each change. */
function ranges(list: readonly Edit[], context: number): [number, number][] {
  const out: [number, number][] = []
  list.forEach((edit, index) => {
    if (edit.op === ' ') return
    const from = Math.max(0, index - context)
    const to = Math.min(list.length, index + context + 1)
    const last = out.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  })
  return out
}

const count = (list: readonly Edit[], op: Op) => list.filter((edit) => edit.op === op).length

/** The hunk of `body`, after so many lines of the old text and of the new one. */
function hunk(body: readonly Edit[], oldBefore: number, newBefore: number): string {
  const oldCount = body.length - count(body, '+')
  const newCount = body.length - count(body, '-')
  const oldStart = oldCount === 0 ? oldBefore : oldBefore + 1
  const newStart = newCount === 0 ? newBefore : newBefore + 1
  const lines = body.flatMap((edit) => {
    const line = `${edit.op}${edit.token.text}`
    return edit.token.bare ? [line, '\\ No newline at end of file'] : [line]
  })
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...lines].join('\n')
}

/** A text's change as a patch, and the lines it adds and takes away. */
export interface Created {
  readonly patch: string
  readonly added: number
  readonly removed: number
}

/**
 * The git-style diff of `path` from `before` to `after`, `context` lines around each change
 * (`Infinity`: the whole file, one hunk); an empty patch when they are the same.
 */
export function createPatch(path: string, before: string, after: string, context = 3): Created {
  const list = edits(tokens(before), tokens(after))
  const hunks: string[] = []
  let [added, removed] = [0, 0]
  for (const [from, to] of ranges(list, context)) {
    const body = list.slice(from, to)
    hunks.push(hunk(body, from - added, from - removed))
    added += count(body, '+')
    removed += count(body, '-')
  }
  if (hunks.length === 0) return { patch: '', added, removed }
  const oldName = before.length === 0 ? '/dev/null' : `a/${path}`
  const newName = after.length === 0 ? '/dev/null' : `b/${path}`
  const patch = [`diff --git a/${path} b/${path}`, `--- ${oldName}`, `+++ ${newName}`, ...hunks, '']
  return { patch: patch.join('\n'), added, removed }
}
