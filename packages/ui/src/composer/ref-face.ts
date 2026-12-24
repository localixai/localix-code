/**
 * How a chip reads: its glyph, its label, a dimmed suffix (the lines, the folder), the full path
 * or what it holds on hover, and whether a click opens it in the editor. One table per ref kind
 * (LS-TYPE-3); the glyphs are drawn in `ref-glyph.tsx`. Also the editor offered as implicit
 * context, as the ref it would attach. Pure, so every label is tested.
 */
import type {
  ActiveEditor,
  ChangeScope,
  ContextRef,
  ContextSource,
  Lines,
  SymbolKind,
} from '@localix-code/contracts'

import { lineSuffix } from '../lib/linkify.ts'
import { basename } from '../lib/paths.ts'

const GLYPHS = [
  'file',
  'file-code',
  'file-doc',
  'file-data',
  'image',
  'folder',
  'selection',
  'problems',
  'terminal',
  'changes',
  'sym-class',
  'sym-function',
  'sym-variable',
  'sym-type',
  'sym-module',
  'commit',
  'branch',
  'session',
  'issue',
  'pull',
  'page',
  'element',
  'card',
  'view',
] as const
export type Glyph = (typeof GLYPHS)[number]

export interface RefFace {
  readonly glyph: Glyph
  readonly label: string
  /** Dimmed after the label: `:3-9`, a folder's name; empty for none. */
  readonly suffix: string
  readonly title: string
  /** What a click opens in the editor; null when the chip opens nothing. */
  readonly open: { readonly path: string; readonly lines: Lines | null } | null
}

const EXTENSION_GLYPHS: Readonly<Record<string, Glyph>> = {
  md: 'file-doc',
  mdx: 'file-doc',
  txt: 'file-doc',
  rst: 'file-doc',
  json: 'file-data',
  jsonc: 'file-data',
  yaml: 'file-data',
  yml: 'file-data',
  toml: 'file-data',
  xml: 'file-data',
  csv: 'file-data',
  lock: 'file-data',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  svg: 'image',
  webp: 'image',
}

const CODE = new Set(
  'ts tsx js jsx mjs cjs rs py go rb java kt swift c h cc cpp hpp cs php sh zsh bash css scss html vue svelte sql lua zig ex exs dart scala'.split(
    ' ',
  ),
)

/** A file's glyph by its extension: code, prose, data, an image, or a plain page. */
export function fileGlyph(path: string): Glyph {
  const name = basename(path).toLowerCase()
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1) : ''
  return EXTENSION_GLYPHS[ext] ?? (CODE.has(ext) ? 'file-code' : 'file')
}

const SYMBOL_GLYPHS: { readonly [K in SymbolKind]: Glyph } = {
  class: 'sym-class',
  interface: 'sym-type',
  type: 'sym-type',
  function: 'sym-function',
  method: 'sym-function',
  variable: 'sym-variable',
  constant: 'sym-variable',
  module: 'sym-module',
  other: 'sym-variable',
}

const SCOPES: { readonly [S in ChangeScope]: { readonly label: string; readonly title: string } } =
  {
    working: { label: 'Changes', title: 'Uncommitted changes' },
    staged: { label: 'Staged changes', title: 'Staged changes' },
  }

type Faces = {
  readonly [K in ContextRef['kind']]: (ref: Extract<ContextRef, { kind: K }>) => RefFace
}

const FACES: Faces = {
  file: (ref) => ({
    glyph: fileGlyph(ref.path),
    label: basename(ref.path),
    suffix: lineSuffix(ref.lines),
    title: ref.path + lineSuffix(ref.lines),
    open: { path: ref.path, lines: ref.lines },
  }),
  folder: (ref) => ({
    glyph: 'folder',
    label: basename(ref.path),
    suffix: '',
    title: ref.path,
    open: null,
  }),
  selection: (ref) => ({
    glyph: 'selection',
    label: basename(ref.path),
    suffix: lineSuffix(ref.lines),
    title: `Selection in ${ref.path}${lineSuffix(ref.lines)}`,
    open: { path: ref.path, lines: ref.lines },
  }),
  symbol: (ref) => ({
    glyph: SYMBOL_GLYPHS[ref.symbol],
    label: ref.name,
    suffix: '',
    title: `${ref.symbol} ${ref.name} in ${ref.path}${lineSuffix(ref.lines)}`,
    open: { path: ref.path, lines: ref.lines },
  }),
  problems: (ref) => ({
    glyph: 'problems',
    label: 'Problems',
    suffix: ref.path ? basename(ref.path) : '',
    title: ref.path ? `Problems in ${ref.path}` : 'Problems in the workspace',
    open: null,
  }),
  terminal: (ref) => ({
    glyph: 'terminal',
    label: ref.terminal,
    suffix: '',
    title: `Terminal ${ref.terminal}: its last command and output`,
    open: null,
  }),
  changes: (ref) => ({
    glyph: 'changes',
    label: SCOPES[ref.scope].label,
    suffix: basename(ref.folder),
    title: `${SCOPES[ref.scope].title} in ${ref.folder}`,
    open: null,
  }),
  commit: (ref) =>
    labelled(
      'commit',
      commitLabel(ref.hash, ref.label),
      `Commit ${ref.hash} in ${ref.folder}: ${ref.label}`,
    ),
  branch: (ref) =>
    labelled(
      'branch',
      ref.label,
      `Branch ${ref.label}: its changes since ${ref.base}, in ${ref.folder}`,
    ),
  session: (ref) => labelled('session', ref.label, `Chat: ${ref.label}`),
  issue: (ref) =>
    labelled('issue', `#${ref.number} ${ref.label}`, `${ref.repo}#${ref.number}: ${ref.label}`),
  pull: (ref) =>
    labelled(
      'pull',
      `#${ref.number} ${ref.label}`,
      `${ref.repo} pull request #${ref.number}: ${ref.label}`,
    ),
  page: (ref) => labelled('page', ref.label, `${ref.label}\n${ref.url}`),
  element: (ref) =>
    labelled(
      'element',
      // By what the person wrote: two comments on one button read apart.
      ref.note === '' ? ref.label : ref.note,
      `${ref.label}: ${roleWords(ref.element.role)} on ${ref.page.label}\n${ref.page.url}\n${ref.note}`,
    ),
  view: (ref) => labelled('view', ref.label, `${ref.label}, open beside the chat`),
  card: (ref) => labelled('card', ref.label, `Card ${ref.card} of the board: ${ref.label}`),
}

/** The glyph of gathered context in a sent message, by where its text came from. */
export const SOURCE_GLYPHS: { readonly [S in ContextSource]: Glyph } = {
  problems: 'problems',
  terminal: 'terminal',
  changes: 'changes',
  commit: 'commit',
  branch: 'branch',
  session: 'session',
  issue: 'issue',
  pull: 'pull',
  page: 'page',
  element: 'element',
  card: 'card',
  view: 'view',
}

/** An element's role as its chip's hover says it: a box with no role of its own is "An element". */
const roleWords = (role: string): string =>
  role === 'generic' || role === '' ? 'An element' : role

const COMMIT_SUBJECT = 40

/** `abc1234 Fix the retry…`: the short hash, then the subject cut to a chip's length. */
function commitLabel(hash: string, label: string): string {
  const short = hash.slice(0, 7)
  const subject = label.startsWith(short) ? label.slice(short.length).trim() : label.trim()
  const cut =
    subject.length > COMMIT_SUBJECT ? `${subject.slice(0, COMMIT_SUBJECT - 1).trimEnd()}…` : subject
  return cut ? `${short} ${cut}` : short
}

/** A chip that only shows what it holds: no suffix, nothing to open. */
const labelled = (glyph: Glyph, label: string, title: string): RefFace => ({
  glyph,
  label,
  suffix: '',
  title,
  open: null,
})

export function refFace(ref: ContextRef): RefFace {
  const face = FACES[ref.kind] as (ref: ContextRef) => RefFace
  return face(ref)
}

/**
 * What the composer offers as implicit context: the focused editor's selection when there is one,
 * else its whole file; with no editor, what the host says the chat sits beside (`sight`: a
 * browser's tab, the board's open card, the session's terminal).
 */
export function implicitRef(
  editor: ActiveEditor | null,
  sight: ContextRef | null = null,
): ContextRef | null {
  if (editor) {
    return editor.selection
      ? { kind: 'selection', path: editor.path, lines: editor.selection }
      : { kind: 'file', path: editor.path, lines: null }
  }
  return sight
}
