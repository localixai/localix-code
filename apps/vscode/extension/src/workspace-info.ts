/**
 * The editor's folders as the core's `workspace` event takes them,
 * read from narrow views of VS Code's objects so the mapping is tested without the editor.
 */
import type { WorkspaceView } from '@localix-code/contracts'

import { isInside } from './own-name.ts'

export interface FolderLike {
  readonly name: string
  readonly uri: { readonly scheme: string; readonly fsPath: string }
}

export type Counts = Pick<WorkspaceView, 'problems' | 'changes' | 'git' | 'gitKnown'>

export const NO_COUNTS: Counts = {
  problems: { errors: 0, warnings: 0 },
  changes: 0,
  git: null,
  gitKnown: false,
}

/** The local folders only: the daemon runs agents on this machine's files. */
export const localFolders = (
  folders: readonly FolderLike[] | undefined,
): readonly { readonly name: string; readonly path: string }[] =>
  (folders ?? [])
    .filter((folder) => folder.uri.scheme === 'file')
    .map((folder) => ({ name: folder.name, path: folder.uri.fsPath }))

export function readWorkspace(
  folders: readonly FolderLike[] | undefined,
  counts: Counts = NO_COUNTS,
): WorkspaceView {
  return {
    folders: localFolders(folders),
    ...counts,
  }
}

/** Errors and warnings of the files inside the workspace's folders. */
export function countProblems(
  files: readonly { readonly path: string; readonly errors: number; readonly warnings: number }[],
  roots: readonly string[],
): WorkspaceView['problems'] {
  const inside = files.filter((file) => roots.some((root) => isInside(file.path, root)))
  return {
    errors: inside.reduce((sum, file) => sum + file.errors, 0),
    warnings: inside.reduce((sum, file) => sum + file.warnings, 0),
  }
}
