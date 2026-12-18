/**
 * The open folder's Git as the core's workspace says it (`WorkspaceView`): its branch, its commits
 * to push and pull, and its uncommitted changes with the lines they add and take away, read through
 * localixd's `git/status`, so the chips over the composer and the new chat's Review show as the
 * app's do. Read on every connection and whenever localixd tells the folder's Git changed; a folder
 * that is no repository, or a read that failed, says no Git. Nothing here touches the disk.
 */
import type { GitView, WorkspaceView } from '@localix-code/contracts'
import type { GitStatusResult } from '@localix-ai/localixd-sdk'

import type { Request } from '../daemon-files.ts'
import type { HostNotes } from '../host-notes.ts'

/** What the workspace says of the folder's Git: none, or its view and how many files changed. */
export interface FolderGit {
  readonly git: GitView | null
  readonly changes: number
}

export const NO_FOLDER_GIT: FolderGit = { git: null, changes: 0 }

/** The lines every change adds and takes away, staged or not; none when localixd did not count. */
function linesOf(files: GitStatusResult['files']): {
  added: number | null
  removed: number | null
} {
  let added = 0
  let removed = 0
  let counted = false
  for (const file of files) {
    for (const lines of [file.staged, file.changed]) {
      if (lines === undefined) continue
      counted = true
      added += lines.added
      removed += lines.removed
    }
  }
  return counted ? { added, removed } : { added: null, removed: null }
}

function folderGitOf(status: GitStatusResult): FolderGit {
  // A folder that is no repository has no branch to show and no changes to review.
  if (!status.repository) return NO_FOLDER_GIT
  return {
    git: {
      branch: status.branch ?? null,
      head: status.head?.slice(0, 7) ?? '',
      ahead: status.ahead,
      behind: status.behind,
      ...linesOf(status.files),
    },
    changes: status.files.length,
  }
}

/** The folder as the core's workspace: the one folder new chats start in (none: no folder).
 *  `known` says its Git was read (no folder has none to read). */
export function workspaceOf(
  folder: string | null,
  git: FolderGit,
  known: boolean = folder === null,
): WorkspaceView {
  return {
    folders:
      folder === null
        ? []
        : [{ name: folder.split('/').findLast(Boolean) ?? folder, path: folder }],
    problems: { errors: 0, warnings: 0 },
    changes: git.changes,
    git: git.git,
    gitKnown: known,
  }
}

/**
 * Follows the folder's Git and tells the core each time it is read: on every connection, on a
 * change localixd tells, and when `read` is called (another folder chosen). An answer for a
 * folder no longer open is dropped.
 */
function followFolderGit(deps: {
  readonly request: Request
  readonly notes: HostNotes
  readonly folder: () => string | null
  readonly tell: (workspace: WorkspaceView) => void
}): { readonly read: () => void; readonly dispose: () => void } {
  let seq = 0
  let disposed = false
  const read = (): void => {
    if (disposed) return
    const folder = deps.folder()
    if (folder === null) return
    const mine = ++seq
    deps.request('_ai.localix/git/status', { root: folder, counts: true }).then(
      (status) => {
        if (!disposed && mine === seq && deps.folder() === folder) {
          deps.tell(workspaceOf(folder, folderGitOf(status), true))
        }
      },
      () => {
        if (!disposed && mine === seq && deps.folder() === folder) {
          deps.tell(workspaceOf(folder, NO_FOLDER_GIT, true))
        }
      },
    )
  }
  const stops = [
    deps.notes.onConnected(read),
    deps.notes.onFilesChanged((note) => {
      if (note.root === deps.folder()) read()
    }),
  ]
  return {
    read,
    dispose: () => {
      disposed = true
      for (const stop of stops.splice(0)) stop()
    },
  }
}

/**
 * Chooses another folder (or none): the core is told it at once with no Git, its Git is read and
 * the project's watch follows it. Choosing the folder already open does nothing.
 */
export function folderSetter(deps: {
  readonly request: Request
  readonly notes: HostNotes
  readonly chosen: {
    readonly get: () => string | null
    readonly set: (next: string | null) => boolean
  }
  readonly feed: (event: { kind: 'workspace'; workspace: WorkspaceView }) => void
  readonly follow: () => Promise<void>
}): { readonly set: (next: string | null) => void; readonly dispose: () => void } {
  const git = followFolderGit({
    request: deps.request,
    notes: deps.notes,
    folder: deps.chosen.get,
    tell: (workspace) => deps.feed({ kind: 'workspace', workspace }),
  })
  return {
    set: (next) => {
      if (!deps.chosen.set(next)) return
      deps.feed({ kind: 'workspace', workspace: workspaceOf(next, NO_FOLDER_GIT) })
      git.read()
      void deps.follow()
    },
    dispose: git.dispose,
  }
}
