/**
 * Rows of the `@` list's levels, pure: the kind rows at the top that lead into a level, a
 * folder's entries (folders first, ignored names left out) and the crumbs down to it, the chats.
 */
import { basename, join, relative, sep } from 'node:path'

import type { Crumb, SessionRow, Suggestion, SuggestionIcon } from '@localix-code/contracts'

import { ago, plural } from './labels.ts'
import { IGNORED_NAMES } from './mention-glob.ts'
import type { Scope } from './scope.ts'
import { encodeScope } from './scope.ts'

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
    lead({ level: 'sessions' }, 'Chats', 'session'),
    ...(github ? [lead({ level: 'github' }, 'GitHub', 'github')] : []),
  ]
}

export interface Entry {
  readonly name: string
  readonly folder: boolean
}

const IGNORED: ReadonlySet<string> = new Set(IGNORED_NAMES)

/** A folder's entries as rows: folders first (each attaches and leads in), then files, by name. */
export function dirRows(path: string, entries: readonly Entry[]): readonly Suggestion[] {
  const byName = (a: Entry, b: Entry): number =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  const kept = entries.filter((entry) => !IGNORED.has(entry.name))
  const folders = kept.filter((entry) => entry.folder).toSorted(byName)
  const files = kept.filter((entry) => !entry.folder).toSorted(byName)
  return [
    ...folders.map((entry): Suggestion => {
      const full = join(path, entry.name)
      return {
        ref: { kind: 'folder', path: full },
        scope: encodeScope({ level: 'dir', path: full }),
        label: entry.name,
        detail: '',
        group: 'folders',
        icon: 'folder',
      }
    }),
    ...files.map((entry): Suggestion => ({
      ref: { kind: 'file', path: join(path, entry.name), lines: null },
      scope: null,
      label: entry.name,
      detail: '',
      group: 'files',
      icon: 'file',
    })),
  ]
}

/** The crumbs from the workspace folder holding `path` down to it; a path outside is one crumb. */
export function dirCrumbs(
  path: string,
  roots: readonly { readonly name: string; readonly path: string }[],
): readonly Crumb[] {
  const root = roots.find(
    (candidate) => path === candidate.path || path.startsWith(candidate.path + sep),
  )
  if (root === undefined)
    return [{ scope: encodeScope({ level: 'dir', path }), label: basename(path) || path }]
  const crumbs: Crumb[] = [
    { scope: encodeScope({ level: 'dir', path: root.path }), label: root.name },
  ]
  let at = root.path
  for (const segment of relative(root.path, path)
    .split(sep)
    .filter((part) => part.length > 0)) {
    at = join(at, segment)
    crumbs.push({ scope: encodeScope({ level: 'dir', path: at }), label: segment })
  }
  return crumbs
}

/** The chats, those in the workspace's folders first, each newest first. */
export function sessionRows(
  rows: readonly SessionRow[],
  folders: readonly string[],
  now: number,
): readonly Suggestion[] {
  const inWorkspace = (row: SessionRow): boolean =>
    folders.some((folder) => row.cwd === folder || row.cwd.startsWith(folder + sep))
  const ordered = rows.toSorted(
    (a, b) => Number(inWorkspace(b)) - Number(inWorkspace(a)) || b.updatedAt - a.updatedAt,
  )
  return ordered.map((row) => {
    const label = row.title.length > 0 ? row.title : 'Untitled chat'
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
