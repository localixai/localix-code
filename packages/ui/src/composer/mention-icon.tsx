/**
 * An `@` row's icon: a file or folder row draws the editor's file icon theme, every other row the
 * codicon its `icon` names (a kind row that leads into a level, a commit, a chat, an issue).
 */
import type { ContextKind, Suggestion, SuggestionIcon } from '@localix-code/contracts'

import { Codicon } from '../icons/icon.tsx'
import { refFace } from './ref-face.ts'
import { RefGlyph } from './ref-glyph.tsx'

const ROW_CODICONS: { readonly [I in SuggestionIcon]: string } = {
  file: 'file',
  folder: 'folder',
  symbol: 'symbol-class',
  selection: 'selection',
  problems: 'warning',
  terminal: 'terminal',
  changes: 'git-compare',
  commit: 'git-commit',
  branch: 'git-branch',
  session: 'comment-discussion',
  issue: 'issues',
  pull: 'git-pull-request',
  github: 'github',
  git: 'source-control',
  editors: 'files',
  card: 'project',
  page: 'globe',
}

/** The refs whose rows take the file icon theme. */
const THEMED: { readonly [K in ContextKind]?: true } = { file: true, folder: true }

/** The path a row's file icon is drawn for: its ref's file or folder, null for anything else. */
function themedPath(row: Suggestion): string | null {
  const ref = row.ref
  if (!ref || !THEMED[ref.kind] || !('path' in ref)) return null
  return ref.path
}

export function MentionIcon({ row }: { readonly row: Suggestion }) {
  const path = themedPath(row)
  if (path !== null && row.ref) return <RefGlyph glyph={refFace(row.ref).glyph} path={path} />
  return <Codicon name={ROW_CODICONS[row.icon]} />
}
