/**
 * The glyphs of context: a file by what it holds (code, prose, data, an image), a folder, a
 * selection, a symbol by its kind, problems, a terminal, changes, a page and an element of one. Each is the editor's own codicon
 * for the same thing, in the text's colour.
 * Given its path, a file or folder takes the editor's file icon theme instead (`file-icon.tsx`).
 */
import { FileIcon } from '../controls/file-icon.tsx'
import { Codicon } from '../icons/icon.tsx'
import type { Glyph } from './ref-face.ts'

/** Each glyph as the codicon the editor draws for the same thing. */
const CODICON_NAMES: { readonly [G in Glyph]: string } = {
  file: 'file',
  'file-code': 'file-code',
  'file-doc': 'markdown',
  'file-data': 'json',
  image: 'file-media',
  folder: 'folder',
  selection: 'selection',
  problems: 'warning',
  terminal: 'terminal',
  changes: 'git-compare',
  'sym-class': 'symbol-class',
  'sym-function': 'symbol-method',
  'sym-variable': 'symbol-variable',
  'sym-type': 'symbol-interface',
  'sym-module': 'symbol-module',
  commit: 'git-commit',
  branch: 'git-branch',
  session: 'comment-discussion',
  issue: 'issues',
  pull: 'git-pull-request',
  page: 'globe',
  element: 'inspect',
  card: 'project',
}

/** The glyphs the editor's file icon theme draws instead, when a path is given. */
const THEMED: { readonly [G in Glyph]?: 'file' | 'folder' } = {
  file: 'file',
  'file-code': 'file',
  'file-doc': 'file',
  'file-data': 'file',
  image: 'file',
  folder: 'folder',
}

export interface RefGlyphProps {
  readonly glyph: Glyph
  readonly size?: number
  /** The file or folder it stands for: drawn with the theme's icon when the theme has one. */
  readonly path?: string | null
}

export function RefGlyph({ glyph, size = 14, path = null }: RefGlyphProps) {
  const themed = THEMED[glyph]
  const own = <Drawn glyph={glyph} size={size} />
  if (!path || !themed) return own
  return <FileIcon path={path} folder={themed === 'folder'} size={size} fallback={own} />
}

function Drawn({ glyph, size }: { readonly glyph: Glyph; readonly size: number }) {
  return <Codicon name={CODICON_NAMES[glyph]} size={size} />
}
