/**
 * Which characters of a row's name the typed query matched, for the suggest list to highlight
 * them as the editor does: the query as one run where the name holds it (at a word start first),
 * else its letters in order wherever they fall. Pure.
 */

import { foldCase } from '@localix-code/view/search'

export interface Segment {
  readonly text: string
  readonly hit: boolean
}

const WORD_START = /[^a-z0-9]/i

/** Where the query starts as one run in `lower`: at a word start first, else anywhere; -1 for none. */
function runAt(lower: string, query: string): number {
  const first = lower.indexOf(query)
  for (let at = first; at >= 0; at = lower.indexOf(query, at + 1)) {
    if (at === 0 || WORD_START.test(lower[at - 1] ?? '')) return at
  }
  return first
}

/** Joins neighbouring characters of the same kind into segments. */
function segments(name: string, hits: ReadonlySet<number>): Segment[] {
  const out: Segment[] = []
  for (let index = 0; index < name.length; index++) {
    const char = name.charAt(index)
    const hit = hits.has(index)
    const last = out.at(-1)
    if (last && last.hit === hit) out[out.length - 1] = { text: last.text + char, hit }
    else out.push({ text: char, hit })
  }
  return out
}

export function matchMarks(name: string, query: string): Segment[] {
  const q = foldCase(query)
  if (q === '' || name === '') return name === '' ? [] : [{ text: name, hit: false }]
  const lower = foldCase(name)
  const run = runAt(lower, q)
  const hits = new Set<number>()
  if (run >= 0) {
    for (let index = run; index < run + q.length; index++) hits.add(index)
    return segments(name, hits)
  }
  let next = 0
  for (let index = 0; index < lower.length; index++) {
    if (lower.charAt(index) === q[next]) {
      hits.add(index)
      next += 1
    }
  }
  return next === q.length ? segments(name, hits) : [{ text: name, hit: false }]
}
