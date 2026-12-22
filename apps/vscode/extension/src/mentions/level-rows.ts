/**
 * Rows of the `@` list's levels, pure: the kind rows at the top that lead into a level, and the
 * chats. A folder's entries and its crumbs are the runtime's (`dirRows`, `dirCrumbs`).
 */
import { basename } from 'node:path'

import type { SessionRow, Suggestion, SuggestionIcon } from '@localix-code/contracts'
import type { Scope } from '@localix-code/runtime'
import { ago, encodeScope, plural } from '@localix-code/runtime'

import { isInside } from '../own-name.ts'

const lead = (scope: Scope, label: string, icon: SuggestionIcon, detail = ''): Suggestion => ({
  ref: null,
  scope: encodeScope(scope),
  label,
  detail,
  group: 'kinds',
  icon,
})

/** The kind rows at the top: Files & Folders (the first folder), Symbols, Git, … GitHub. */
export function kindRows(firstFolder: string | null, github: boolean): readonly Suggestion[] {
  return [
    ...(firstFolder === null
      ? []
      : [lead({ level: 'dir', path: firstFolder }, 'Files & Folders', 'folder')]),
    lead({ level: 'symbols' }, 'Symbols', 'symbol'),
    lead({ level: 'git' }, 'Git', 'git'),
    lead({ level: 'terminals' }, 'Terminals', 'terminal'),
    lead({ level: 'problems' }, 'Problems', 'problems'),
    lead({ level: 'sessions' }, 'Sessions', 'session'),
    ...(github ? [lead({ level: 'github' }, 'GitHub', 'github')] : []),
  ]
}

/** The chats, those in the workspace's folders first, each newest first. */
export function sessionRows(
  rows: readonly SessionRow[],
  folders: readonly string[],
  now: number,
): readonly Suggestion[] {
  const inWorkspace = (row: SessionRow): boolean =>
    folders.some((folder) => isInside(row.cwd, folder))
  const ordered = rows.toSorted(
    (a, b) => Number(inWorkspace(b)) - Number(inWorkspace(a)) || b.updatedAt - a.updatedAt,
  )
  return ordered.map((row) => {
    const label = row.title.length > 0 ? row.title : 'Untitled session'
    return {
      ref: { kind: 'session', session: row.id, label },
      scope: null,
      label,
      detail: [row.harness?.name, ago(row.updatedAt, now)]
        .filter((part) => part !== undefined)
        .join(' · '),
      group: 'sessions',
      icon: 'session',
    }
  })
}

/** The problems level: the workspace's, then each file's with its count, most first. */
export function problemLevelRows(
  workspace: number,
  files: readonly { readonly path: string; readonly count: number; readonly where: string }[],
): readonly Suggestion[] {
  const all: Suggestion[] =
    workspace > 0
      ? [
          {
            ref: { kind: 'problems', path: null },
            scope: null,
            label: 'All problems',
            detail: plural(workspace, 'problem'),
            group: 'context',
            icon: 'problems',
          },
        ]
      : []
  const perFile = files
    .filter((file) => file.count > 0)
    .toSorted((a, b) => b.count - a.count || a.path.localeCompare(b.path))
    .map((file): Suggestion => ({
      ref: { kind: 'problems', path: file.path },
      scope: null,
      label: basename(file.path),
      detail: [plural(file.count, 'problem'), file.where]
        .filter((part) => part.length > 0)
        .join(' · '),
      group: 'context',
      icon: 'problems',
    }))
  return [...all, ...perFile]
}
