/**
 * The sections of the context picker, pure: which section each `@` row belongs to (by its
 * group), in the order the picker shows them, and the editor's icon for each row's icon.
 */
import type { Suggestion, SuggestionGroup, SuggestionIcon } from '@localix-code/contracts'

const SECTIONS = [
  'Open Editors',
  'Context',
  'Files & Folders',
  'Symbols',
  'Git',
  'Sessions',
  'GitHub',
  'Browse',
] as const
export type Section = (typeof SECTIONS)[number]

const BY_GROUP: Readonly<Record<SuggestionGroup, Section>> = {
  editors: 'Open Editors',
  context: 'Context',
  files: 'Files & Folders',
  folders: 'Files & Folders',
  symbols: 'Symbols',
  git: 'Git',
  sessions: 'Sessions',
  github: 'GitHub',
  kinds: 'Browse',
}

/** The codicon each row icon is drawn with. */
export const ICONS: Readonly<Record<SuggestionIcon, string>> = {
  file: 'file',
  folder: 'folder',
  symbol: 'symbol-method',
  selection: 'selection',
  problems: 'warning',
  terminal: 'terminal',
  changes: 'diff',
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

/** The rows by section, in `SECTIONS` order, empty sections left out. */
export function bySection(
  rows: readonly Suggestion[],
): readonly { readonly section: Section; readonly rows: readonly Suggestion[] }[] {
  return SECTIONS.map((section) => ({
    section,
    rows: rows.filter((row) => BY_GROUP[row.group] === section),
  })).filter((entry) => entry.rows.length > 0)
}
