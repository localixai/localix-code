/**
 * The `@` list's context rows, pure, from what the editor has now: the active selection, the
 * problems (workspace and active file) with their counts, each terminal with its last command,
 * and each repository's changes and staged changes with their counts; and the rows of a file and
 * a folder (which also leads into it).
 */
import { basename, dirname } from 'node:path'

import type { Lines, Suggestion } from '@localix-code/contracts'

import { linesLabel } from '../context/resolve-draft.ts'
import { plural } from './labels.ts'
import { encodeScope } from './scope.ts'

export interface ContextSnapshot {
  readonly selection: { readonly path: string; readonly lines: Lines } | null
  readonly problems: {
    readonly workspace: number
    readonly active: { readonly path: string; readonly count: number } | null
  }
  readonly terminals: readonly { readonly name: string; readonly last: string | null }[]
  readonly repositories: readonly {
    readonly folder: string
    readonly name: string
    readonly working: number
    readonly staged: number
  }[]
}

function selectionRows(snapshot: ContextSnapshot): Suggestion[] {
  const { selection } = snapshot
  if (selection === null) return []
  return [
    {
      ref: { kind: 'selection', path: selection.path, lines: selection.lines },
      label: linesLabel(selection.path, selection.lines),
      detail: 'Selection',
      group: 'context',
      scope: null,
      icon: 'selection',
    },
  ]
}

/** The problems of the workspace and of the active file, each only when there are some. */
function problemRows(snapshot: ContextSnapshot): Suggestion[] {
  const { workspace, active } = snapshot.problems
  const rows: Suggestion[] = []
  if (workspace > 0) {
    rows.push({
      ref: { kind: 'problems', path: null },
      label: 'Problems',
      detail: `${plural(workspace, 'problem')} in the workspace`,
      group: 'context',
      scope: null,
      icon: 'problems',
    })
  }
  if (active !== null && active.count > 0) {
    rows.push({
      ref: { kind: 'problems', path: active.path },
      label: `Problems in ${basename(active.path)}`,
      detail: plural(active.count, 'problem'),
      group: 'context',
      scope: null,
      icon: 'problems',
    })
  }
  return rows
}

export function terminalRow(name: string, last: string | null): Suggestion {
  return {
    ref: { kind: 'terminal', terminal: name },
    scope: null,
    label: `Terminal: ${name}`,
    detail: last ?? '',
    group: 'context',
    icon: 'terminal',
  }
}

function terminalRows(snapshot: ContextSnapshot): Suggestion[] {
  return snapshot.terminals.map((terminal) => terminalRow(terminal.name, terminal.last))
}

function changeRows(snapshot: ContextSnapshot): Suggestion[] {
  return snapshot.repositories.flatMap((repo): Suggestion[] => [
    {
      ref: { kind: 'changes', folder: repo.folder, scope: 'working' },
      scope: null,
      label: `Changes in ${repo.name}`,
      detail: plural(repo.working, 'file'),
      group: 'context',
      icon: 'changes',
    },
    ...(repo.staged > 0
      ? [
          {
            ref: { kind: 'changes', folder: repo.folder, scope: 'staged' } as const,
            scope: null,
            label: `Staged in ${repo.name}`,
            detail: plural(repo.staged, 'file'),
            group: 'context' as const,
            icon: 'changes' as const,
          },
        ]
      : []),
  ])
}

export function contextRows(snapshot: ContextSnapshot): readonly Suggestion[] {
  return [
    ...selectionRows(snapshot),
    ...problemRows(snapshot),
    ...terminalRows(snapshot),
    ...changeRows(snapshot),
  ]
}

/** A file's row: its name, and its folder relative to the workspace beside it. */
export function fileRow(path: string, relative: string, group: 'editors' | 'files'): Suggestion {
  const folder = dirname(relative)
  return {
    ref: { kind: 'file', path, lines: null },
    label: basename(path),
    detail: folder === '.' ? '' : folder,
    group,
    scope: null,
    icon: 'file',
  }
}

export function folderRow(path: string, relative: string): Suggestion {
  const parent = dirname(relative)
  return {
    ref: { kind: 'folder', path },
    label: basename(path),
    detail: parent === '.' ? '' : parent,
    group: 'folders',
    scope: encodeScope({ level: 'dir', path }),
    icon: 'folder',
  }
}

/** The folders on the way to the found files under `root`, each once, for folder rows. */
export function foldersOf(root: string, files: readonly string[]): readonly string[] {
  const folders = new Set<string>()
  for (const file of files) {
    for (
      let folder = dirname(file);
      folder.startsWith(root) && folder !== root;
      folder = dirname(folder)
    ) {
      if (folders.has(folder)) break
      folders.add(folder)
    }
  }
  return [...folders]
}
