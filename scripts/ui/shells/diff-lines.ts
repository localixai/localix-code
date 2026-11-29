//! Read the line ranges and edited text of a single Git patch.

export type Line = { number: number; text: string }
export type Row = { before?: Line; after?: Line; changed?: boolean }
export type Hunk = { before: number; after: number; label: string; rows: Row[] }

export function patch(text: string) {
  const hunks: Hunk[] = []
  let hunk: Hunk | undefined
  let before = 0, after = 0, left = 0, right = 0
  let removed: Line[] = [], added: Line[] = []
  let binary = false, noNewline = false
  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      hunk?.rows.push({ before: removed[i], after: added[i], changed: true })
    }
    removed = []
    added = []
  }
  for (const line of text.split('\n')) {
    const range = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line)
    if (range) {
      flush()
      before = Number(range[1])
      after = Number(range[3])
      left = Number(range[2] ?? 1)
      right = Number(range[4] ?? 1)
      hunk = { before, after, label: range[5].trim(), rows: [] }
      hunks.push(hunk)
    } else if (line === '\\ No newline at end of file') {
      noNewline = true
    } else if (hunk && line[0] === '-' && left > 0) {
      removed.push({ number: before++, text: line.slice(1) })
      left--
    } else if (hunk && line[0] === '+' && right > 0) {
      added.push({ number: after++, text: line.slice(1) })
      right--
    } else if (hunk && line[0] === ' ' && left > 0 && right > 0) {
      flush()
      hunk.rows.push({ before: { number: before++, text: line.slice(1) },
        after: { number: after++, text: line.slice(1) } })
      left--
      right--
    } else if (!hunk && /^(Binary files |GIT binary patch)/.test(line)) {
      binary = true
    }
  }
  flush()
  return { hunks, binary, noNewline }
}

// Trim the common edges of a replacement without splitting a Unicode character.
export function changedText(text: string, other: string | undefined): [string, string, string] {
  if (other === undefined || other === text) return ['', text, '']
  const a = [...text], b = [...other]
  const shared = Math.min(a.length, b.length)
  let start = 0, end = 0
  while (start < shared && a[start] === b[start]) start++
  while (end < shared - start && a[a.length - end - 1] === b[b.length - end - 1]) end++
  return [a.slice(0, start).join(''), a.slice(start, a.length - end).join(''), a.slice(a.length - end).join('')]
}
