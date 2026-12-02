/**
 * The parser of unified diffs: git's multi-file form (`diff --git`, modes, renames and copies)
 * and the plain one (`---`/`+++` alone), hunks with their counts, `\ No newline at end of file`,
 * and CRLF line ends. Lines that are none of these (an `index` line, a binary note) are skipped;
 * a hunk ends when its counts are met, so a removed line that starts `--` is never a header.
 */
import type { PatchFile, PatchHunk, PatchLine, PatchLineKind, PatchOp } from './types.ts'

interface FileDraft {
  oldPath: string | null | undefined
  newPath: string | null | undefined
  op: PatchOp | null
  sawOld: boolean
  readonly hunks: PatchHunk[]
}

interface HunkDraft {
  readonly header: string
  readonly oldStart: number
  readonly oldCount: number
  readonly newStart: number
  readonly newCount: number
  readonly lines: PatchLine[]
  oldLine: number
  newLine: number
  oldLeft: number
  newLeft: number
  oldMissing: boolean
  newMissing: boolean
  last: PatchLineKind | null
}

interface Parser {
  readonly files: PatchFile[]
  file: FileDraft | null
  hunk: HunkDraft | null
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
const GIT_PATHS = /^a\/(.+) b\/(.+)$/

function cleanPath(raw: string, prefix: string): string | null {
  const cut = raw.split('\t')[0] ?? raw
  let path = cut.trim()
  if (path === '/dev/null') return null
  if (path.length > 1 && path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1)
  return path.startsWith(prefix) ? path.slice(prefix.length) : path
}

function opOf(draft: FileDraft): PatchOp {
  if (draft.op) return draft.op
  if (draft.oldPath === null) return 'add'
  if (draft.newPath === null) return 'delete'
  return 'modify'
}

function closeHunk(parser: Parser): void {
  const { hunk, file } = parser
  if (!hunk || !file) return
  file.hunks.push({
    header: hunk.header,
    oldStart: hunk.oldStart,
    oldCount: hunk.oldCount,
    newStart: hunk.newStart,
    newCount: hunk.newCount,
    lines: hunk.lines,
    oldMissingNewline: hunk.oldMissing,
    newMissingNewline: hunk.newMissing,
  })
  parser.hunk = null
}

function closeFile(parser: Parser): void {
  closeHunk(parser)
  const draft = parser.file
  if (!draft) return
  const lines = draft.hunks.flatMap((hunk) => hunk.lines)
  parser.files.push({
    oldPath: draft.oldPath ?? null,
    newPath: draft.newPath ?? null,
    op: opOf(draft),
    added: lines.filter((line) => line.new !== null && line.old === null).length,
    removed: lines.filter((line) => line.old !== null && line.new === null).length,
    hunks: draft.hunks,
  })
  parser.file = null
}

function openFile(parser: Parser): FileDraft {
  closeFile(parser)
  const file: FileDraft = {
    oldPath: undefined,
    newPath: undefined,
    op: null,
    sawOld: false,
    hunks: [],
  }
  parser.file = file
  return file
}

function currentFile(parser: Parser): FileDraft {
  closeHunk(parser)
  return parser.file ?? openFile(parser)
}

function startHunk(parser: Parser, line: string): void {
  const match = HUNK.exec(line)
  if (!match) return
  currentFile(parser)
  const oldStart = Number(match[1])
  const newStart = Number(match[3])
  const oldCount = match[2] === undefined ? 1 : Number(match[2])
  const newCount = match[4] === undefined ? 1 : Number(match[4])
  parser.hunk = {
    header: line,
    oldStart,
    oldCount,
    newStart,
    newCount,
    lines: [],
    oldLine: oldStart,
    newLine: newStart,
    oldLeft: oldCount,
    newLeft: newCount,
    oldMissing: false,
    newMissing: false,
    last: null,
  }
}

type Header = readonly [prefix: string, handle: (parser: Parser, rest: string) => void]

const HEADERS: readonly Header[] = [
  [
    'diff --git ',
    (parser, rest) => {
      const file = openFile(parser)
      const paths = GIT_PATHS.exec(rest)
      if (paths) [file.oldPath, file.newPath] = [paths[1], paths[2]]
    },
  ],
  [
    '--- ',
    (parser, rest) => {
      const draft = parser.file
      const file = !draft || draft.sawOld || draft.hunks.length > 0 ? openFile(parser) : draft
      closeHunk(parser)
      file.oldPath = cleanPath(rest, 'a/')
      file.sawOld = true
    },
  ],
  ['+++ ', (parser, rest) => void (currentFile(parser).newPath = cleanPath(rest, 'b/'))],
  ['@@ ', (parser, rest) => startHunk(parser, `@@ ${rest}`)],
  ['new file mode', (parser) => void (currentFile(parser).op = 'add')],
  ['deleted file mode', (parser) => void (currentFile(parser).op = 'delete')],
  ['rename from ', (parser, rest) => moved(parser, 'move', rest, 'oldPath')],
  ['rename to ', (parser, rest) => moved(parser, 'move', rest, 'newPath')],
  ['copy from ', (parser, rest) => moved(parser, 'copy', rest, 'oldPath')],
  ['copy to ', (parser, rest) => moved(parser, 'copy', rest, 'newPath')],
]

function moved(parser: Parser, op: PatchOp, path: string, side: 'oldPath' | 'newPath'): void {
  const file = currentFile(parser)
  file.op = op
  file[side] = path
}

const BODY: Readonly<Record<string, PatchLineKind>> = {
  ' ': 'context',
  '': 'context',
  '-': 'removed',
  '+': 'added',
}

/** One line of a hunk's body, counted on the sides it is on. */
function bodyLine(hunk: HunkDraft, kind: PatchLineKind, text: string): void {
  const onOld = kind !== 'added'
  const onNew = kind !== 'removed'
  hunk.lines.push({
    kind,
    text,
    old: onOld ? hunk.oldLine : null,
    new: onNew ? hunk.newLine : null,
  })
  if (onOld) [hunk.oldLine, hunk.oldLeft] = [hunk.oldLine + 1, hunk.oldLeft - 1]
  if (onNew) [hunk.newLine, hunk.newLeft] = [hunk.newLine + 1, hunk.newLeft - 1]
  hunk.last = kind
}

function noNewline(hunk: HunkDraft): void {
  if (hunk.last === null) return
  if (hunk.last !== 'added') hunk.oldMissing = true
  if (hunk.last !== 'removed') hunk.newMissing = true
}

function step(parser: Parser, line: string): void {
  const hunk = parser.hunk
  if (hunk && (hunk.oldLeft > 0 || hunk.newLeft > 0)) {
    const kind = BODY[line.slice(0, 1)]
    if (kind) return bodyLine(hunk, kind, line.slice(1))
  }
  if (hunk && line.startsWith('\\')) return noNewline(hunk)
  const header = HEADERS.find(([prefix]) => line.startsWith(prefix))
  if (header) return header[1](parser, line.slice(header[0].length))
  closeHunk(parser)
}

/** Every file of a unified diff, in order. Text that holds no diff gives none. */
export function parsePatch(text: string): readonly PatchFile[] {
  const lines = text.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))
  if (lines.at(-1) === '') lines.pop()
  const parser: Parser = { files: [], file: null, hunk: null }
  for (const line of lines) step(parser, line)
  closeFile(parser)
  return parser.files
}
