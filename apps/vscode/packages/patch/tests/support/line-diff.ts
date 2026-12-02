/**
 * A small line diff for tests: the unified diff (git's form, three lines of context) that turns
 * one text into another, by the longest common subsequence. A last line without its newline is a
 * line of its own kind, so a change of the final newline shows as git shows it.
 */

interface Token {
  readonly text: string
  readonly bare: boolean
}

type Edit = { readonly op: ' ' | '-' | '+'; readonly token: Token }

function tokens(text: string): Token[] {
  if (text.length === 0) return []
  const eol = text.endsWith('\n')
  const lines = (eol ? text.slice(0, -1) : text).split('\n')
  return lines.map((line, index) => ({ text: line, bare: !eol && index === lines.length - 1 }))
}

const same = (a: Token, b: Token) => a.text === b.text && a.bare === b.bare

function edits(from: readonly Token[], to: readonly Token[]): Edit[] {
  const rows = from.length + 1
  const cols = to.length + 1
  const lcs: number[] = Array.from({ length: rows * cols }, () => 0)
  const at = (i: number, j: number) => lcs[i * cols + j] ?? 0
  for (let i = from.length - 1; i >= 0; i -= 1) {
    for (let j = to.length - 1; j >= 0; j -= 1) {
      const a = from[i]
      const b = to[j]
      lcs[i * cols + j] =
        a && b && same(a, b) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const out: Edit[] = []
  let i = 0
  let j = 0
  while (i < from.length || j < to.length) {
    const a = from[i]
    const b = to[j]
    if (a && b && same(a, b)) {
      out.push({ op: ' ', token: a })
      ;[i, j] = [i + 1, j + 1]
    } else if (b && (!a || at(i, j + 1) >= at(i + 1, j))) {
      out.push({ op: '+', token: b })
      j += 1
    } else if (a) {
      out.push({ op: '-', token: a })
      i += 1
    }
  }
  return out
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

function hunk(list: readonly Edit[], [from, to]: [number, number]): string {
  const before = list.slice(0, from)
  const oldBefore = before.filter((edit) => edit.op !== '+').length
  const newBefore = before.filter((edit) => edit.op !== '-').length
  const body = list.slice(from, to)
  const oldCount = body.filter((edit) => edit.op !== '+').length
  const newCount = body.filter((edit) => edit.op !== '-').length
  const oldStart = oldCount === 0 ? oldBefore : oldBefore + 1
  const newStart = newCount === 0 ? newBefore : newBefore + 1
  const lines = body.flatMap((edit) => {
    const line = `${edit.op}${edit.token.text}`
    return edit.token.bare ? [line, '\\ No newline at end of file'] : [line]
  })
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...lines].join('\n')
}

/** The git-style diff of `path` from `before` to `after`; empty when they are the same. */
export function lineDiff(path: string, before: string, after: string, context = 3): string {
  const list = edits(tokens(before), tokens(after))
  const hunks = ranges(list, context).map((range) => hunk(list, range))
  if (hunks.length === 0) return ''
  const oldName = before.length === 0 ? '/dev/null' : `a/${path}`
  const newName = after.length === 0 ? '/dev/null' : `b/${path}`
  return [`diff --git a/${path} b/${path}`, `--- ${oldName}`, `+++ ${newName}`, ...hunks, ''].join(
    '\n',
  )
}
