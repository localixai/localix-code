//! Marks the words that differ between a removed line and the added line it is paired with.
import { nth } from '../shared/nth'

// A marked stretch of a line, in its own string's indices: [start, end).
export type Mark = [number, number]

// Words, runs of space and single other characters, by Unicode letter and number.
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu
// Past this many cells of the comparison's table, a pair is tinted whole rather than compared.
const CELLS = 160_000
// A pair whose shared text (spaces aside) is under this share of the shorter line has nothing
// worth marking: it is tinted whole.
const SHARED = 0.25

const tokens = (text: string) => text.match(TOKEN) ?? []
const solid = (token: string) => token.trim().length

// The changed words of `before` and `after`, or null when the pair is to be tinted whole: it
// shares too little, or is too long to compare at once.
export function words(before: string, after: string): [Mark[], Mark[]] | null {
  if (before === after) return [[], []]
  const a = tokens(before),
    b = tokens(after)
  // The common head and tail cost nothing to find and shrink the table.
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  const midA = a.slice(head, a.length - tail),
    midB = b.slice(head, b.length - tail)
  if (midA.length * midB.length > CELLS) return null
  const keptA = new Uint8Array(a.length),
    keptB = new Uint8Array(b.length)
  for (let i = 0; i < head; i++) keptA[i] = keptB[i] = 1
  for (let i = 0; i < tail; i++) keptA[a.length - 1 - i] = keptB[b.length - 1 - i] = 1
  common(midA, midB, keptA.subarray(head), keptB.subarray(head))
  let shared = 0,
    solidA = 0,
    solidB = 0
  a.forEach((token, at) => {
    solidA += solid(token)
    if (keptA[at]) shared += solid(token)
  })
  for (const token of b) solidB += solid(token)
  if (shared < SHARED * Math.min(solidA, solidB)) return null
  return [marks(a, keptA), marks(b, keptB)]
}

// The longest common subsequence of two token lists, its members flagged in `keptA`, `keptB`.
function common(a: string[], b: string[], keptA: Uint8Array, keptB: Uint8Array) {
  const n = a.length,
    m = b.length
  if (!n || !m) return
  const table = new Uint32Array((n + 1) * (m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const at = i * (m + 1) + j
      table[at] =
        a[i] === b[j]
          ? nth(table, at + m + 2) + 1
          : Math.max(nth(table, at + m + 1), nth(table, at + 1))
    }
  }
  let i = 0,
    j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keptA[i++] = 1
      keptB[j++] = 1
    } else if (nth(table, (i + 1) * (m + 1) + j) >= nth(table, i * (m + 1) + j + 1)) i++
    else j++
  }
}

// The stretches of tokens not kept; a changed word after only kept space joins the mark before.
function marks(list: string[], kept: Uint8Array): Mark[] {
  const out: Mark[] = []
  let at = 0,
    bridge = false
  list.forEach((token, place) => {
    const end = at + token.length
    if (!kept[place]) {
      const last = out.at(-1)
      if (last && bridge) last[1] = end
      else out.push([at, end])
      bridge = true
    } else if (token.trim()) bridge = false
    at = end
  })
  return out
}
