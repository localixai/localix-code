//! Reads a unified Git diff into numbered lines, its change blocks and the folds of what did not change.
import { nth } from '../shared/nth'

// A line of the comparison: kept (' '), removed ('-') or added ('+'), with its number on each side
// it is on (0 on the side it is not), and whether the file ends after it with no newline.
type Kind = ' ' | '-' | '+'
export type Line = { kind: Kind; old: number; new: number; text: string; noEol?: boolean }

// A run of changed lines, as `git apply --unidiff-zero` takes it: a side with no lines starts at
// the line before the place (0 at the top of the file), as Git's own zero-context ranges do.
export type Block = {
  from: number
  to: number
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: string[]
}

export type Parsed = { lines: Line[]; blocks: Block[]; gaps: Set<number>; binary: boolean }

const RANGE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
const NO_EOL = '\\ No newline at end of file'

// The lines of a patch, whatever line ends it was written with. No header or range line is kept.
export function parse(text: string): Parsed {
  const lines: Line[] = [],
    gaps = new Set<number>()
  // Where each hunk begins, and the numbers of the lines just before it on each side.
  const heads = new Map<number, [number, number]>()
  let old = 0,
    now = 0,
    left = 0,
    right = 0,
    binary = false,
    inside = false,
    expected = 1
  for (const raw of text.split(/\r?\n/)) {
    const range = RANGE.exec(raw)
    if (range) {
      old = Number(range[1])
      now = Number(range[3])
      left = Number(range[2] ?? 1)
      right = Number(range[4] ?? 1)
      // A side of no lines names the line before it.
      const first = left ? old : old + 1
      if (lines.length && first !== expected) gaps.add(lines.length)
      heads.set(lines.length, [left ? old - 1 : old, right ? now - 1 : now])
      inside = true
      continue
    }
    if (raw === NO_EOL || raw.startsWith('\\ ')) {
      const last = lines.at(-1)
      if (last && inside) last.noEol = true
      continue
    }
    if (!inside) {
      if (/^(Binary files |GIT binary patch)/.test(raw)) binary = true
      continue
    }
    const sign = raw[0]
    if (sign === '-' && left > 0) {
      lines.push({ kind: '-', old: old++, new: 0, text: raw.slice(1) })
      left--
    } else if (sign === '+' && right > 0) {
      lines.push({ kind: '+', old: 0, new: now++, text: raw.slice(1) })
      right--
    } else if ((sign === ' ' || raw === '') && left > 0 && right > 0) {
      lines.push({ kind: ' ', old: old++, new: now++, text: raw.slice(1) })
      left--
      right--
    } else if (!left && !right) {
      inside = false
      if (/^(Binary files |GIT binary patch)/.test(raw)) binary = true
    }
    expected = old
  }
  return { lines, blocks: blocksOf(lines, gaps, heads), gaps, binary }
}

function blocksOf(lines: Line[], gaps: Set<number>, heads: Map<number, [number, number]>): Block[] {
  const blocks: Block[] = []
  let lastOld = 0,
    lastNew = 0,
    at = 0
  while (at < lines.length) {
    const line = nth(lines, at),
      head = heads.get(at)
    if (head) [lastOld, lastNew] = head
    if (line.kind === ' ') {
      lastOld = line.old
      lastNew = line.new
      at++
      continue
    }
    const from = at
    while (at < lines.length && nth(lines, at).kind !== ' ' && (at === from || !gaps.has(at))) at++
    const run = lines.slice(from, at)
    const removed = run.filter((one) => one.kind === '-'),
      added = run.filter((one) => one.kind === '+')
    blocks.push({
      from,
      to: at,
      oldStart: removed[0]?.old ?? lastOld,
      oldLines: removed.length,
      newStart: added[0]?.new ?? lastNew,
      newLines: added.length,
      lines: run.flatMap((one) =>
        one.noEol ? [one.kind + one.text, NO_EOL] : [one.kind + one.text],
      ),
    })
    if (removed.length) lastOld = removed.at(-1)!.old
    if (added.length) lastNew = added.at(-1)!.new
  }
  return blocks
}

// The block a hunk action posts: its ranges and its lines, nothing of where it is drawn.
export function blockMessage({ oldStart, oldLines, newStart, newLines, lines }: Block) {
  return { oldStart, oldLines, newStart, newLines, lines }
}

// What is drawn of a section: runs of lines, the folds of unchanged runs longer than `LONG`
// (`CONTEXT` lines kept on each side that touches a change), and the places between hunks the
// patch does not hold. A fold is known by the old number of its first hidden line, so it stays
// open across a refresh while that line is still there.
export type Part =
  | { type: 'lines'; from: number; to: number }
  | { type: 'fold'; from: number; to: number; key: number }
  | { type: 'gap' }

const CONTEXT = 3,
  LONG = 8

export function fold(lines: Line[], gaps: Set<number>, open: ReadonlySet<number>): Part[] {
  const parts: Part[] = []
  const changed = lines.some((line) => line.kind !== ' ')
  let at = 0
  const shown = (from: number, to: number) => {
    if (to <= from) return
    const last = parts.at(-1)
    if (last?.type === 'lines' && last.to === from) last.to = to
    else parts.push({ type: 'lines', from, to })
  }
  while (at < lines.length) {
    if (gaps.has(at) && at > 0) parts.push({ type: 'gap' })
    if (nth(lines, at).kind !== ' ') {
      shown(at, at + 1)
      at++
      continue
    }
    let end = at + 1
    while (end < lines.length && nth(lines, end).kind === ' ' && !gaps.has(end)) end++
    const head = at === 0 || gaps.has(at),
      tail = end === lines.length || gaps.has(end)
    const from = head ? at : at + CONTEXT,
      to = tail ? end : end - CONTEXT
    const hide = changed && end - at > LONG && to > from && !(head && tail)
    if (hide && !open.has(nth(lines, from).old)) {
      shown(at, from)
      parts.push({ type: 'fold', from, to, key: nth(lines, from).old })
      shown(to, end)
    } else shown(at, end)
    at = end
  }
  return parts
}
