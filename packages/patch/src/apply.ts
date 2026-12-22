/**
 * A parsed file's hunks applied to a text, forward (old → new) or in reverse (new → old). Each
 * hunk is looked for where its header says, then at the nearest place within a small offset (the
 * file moved under it), never before the previous hunk. A hunk found nowhere gives null: the
 * caller shows the hunks instead. CRLF texts stay CRLF; the newline at the end follows the patch.
 */
import type { PatchFile, PatchHunk, PatchLine } from './types.ts'

/** How far from its header's line a hunk is looked for. */
export const MAX_OFFSET = 100

interface Lines {
  readonly lines: readonly string[]
  /** The text ends with a newline (an empty text counts as one, so added lines end with it). */
  readonly eol: boolean
  readonly newline: string
}

function split(text: string): Lines {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  if (text.length === 0) return { lines: [], eol: true, newline }
  const eol = text.endsWith('\n')
  const body = eol ? text.slice(0, text.endsWith('\r\n') ? -2 : -1) : text
  return { lines: body.split(/\r?\n/), eol, newline }
}

function join({ lines, eol, newline }: Lines): string {
  if (lines.length === 0) return ''
  return lines.join(newline) + (eol ? newline : '')
}

const oldSide = (line: PatchLine) => line.old !== null
const newSide = (line: PatchLine) => line.new !== null
const textOf = (line: PatchLine) => line.text

function matchesAt(source: readonly string[], at: number, want: readonly string[]): boolean {
  if (at < 0 || at + want.length > source.length) return false
  return want.every((line, index) => source[at + index] === line)
}

/** The index nearest `expected`, not before `floor`, where `want` stands in `source`. */
function locate(
  source: readonly string[],
  want: readonly string[],
  expected: number,
  floor: number,
) {
  for (let offset = 0; offset <= MAX_OFFSET; offset += 1) {
    for (const at of offset === 0 ? [expected] : [expected - offset, expected + offset]) {
      if (at >= floor && matchesAt(source, at, want)) return at
    }
  }
  return null
}

interface Applied {
  readonly out: string[]
  readonly pos: number
  readonly drift: number
  readonly atEnd: PatchHunk | null
}

function applyHunk(source: readonly string[], state: Applied, hunk: PatchHunk): Applied | null {
  const want = hunk.lines.filter(oldSide).map(textOf)
  const start = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1
  const at = locate(source, want, start + state.drift, state.pos)
  if (at === null) return null
  const end = at + want.length
  if (hunk.oldMissingNewline && end !== source.length) return null
  // Line by line: a long file's lines are more than a call takes as its arguments.
  for (let line = state.pos; line < at; line += 1) state.out.push(source[line] ?? '')
  for (const line of hunk.lines) if (newSide(line)) state.out.push(textOf(line))
  return { out: state.out, pos: end, drift: at - start, atEnd: end === source.length ? hunk : null }
}

function finalNewline(eol: boolean, last: PatchHunk | null): boolean {
  if (!last) return eol
  if (last.newMissingNewline) return false
  return last.oldMissingNewline ? true : eol
}

function applyHunks(text: string, hunks: readonly PatchHunk[]): string | null {
  const source = split(text)
  let state: Applied | null = { out: [], pos: 0, drift: 0, atEnd: null }
  for (const hunk of hunks) {
    state = applyHunk(source.lines, state, hunk)
    if (!state) return null
  }
  const lines = [...state.out, ...source.lines.slice(state.pos)]
  const ended = state.pos === source.lines.length ? state.atEnd : null
  return join({ lines, eol: finalNewline(source.eol, ended), newline: source.newline })
}

function invertLine(line: PatchLine): PatchLine {
  const kind = line.old === null ? 'removed' : line.new === null ? 'added' : 'context'
  return { kind, text: line.text, old: line.new, new: line.old }
}

function invertHunk(hunk: PatchHunk): PatchHunk {
  return {
    header: `@@ -${hunk.newStart},${hunk.newCount} +${hunk.oldStart},${hunk.oldCount} @@`,
    oldStart: hunk.newStart,
    oldCount: hunk.newCount,
    newStart: hunk.oldStart,
    newCount: hunk.oldCount,
    lines: hunk.lines.map(invertLine),
    oldMissingNewline: hunk.newMissingNewline,
    newMissingNewline: hunk.oldMissingNewline,
  }
}

const INVERSE_OP = {
  add: 'delete',
  delete: 'add',
  modify: 'modify',
  move: 'move',
  copy: 'copy',
} as const

/** The same change undone: new is old, added is removed. */
export function invert(file: PatchFile): PatchFile {
  return {
    oldPath: file.newPath,
    newPath: file.oldPath,
    op: INVERSE_OP[file.op],
    added: file.removed,
    removed: file.added,
    hunks: file.hunks.map(invertHunk),
  }
}

/** The new text from the old one, or null when a hunk does not apply. */
export function applyForward(text: string, file: PatchFile): string | null {
  return applyHunks(text, file.hunks)
}

/** The old text from the new one, or null when a hunk does not apply. */
export function applyReverse(text: string, file: PatchFile): string | null {
  return applyHunks(text, invert(file).hunks)
}
