/**
 * A project read through localixd, for the pages that show it (the phone, the web): a folder's
 * entries (`files/list`), the Git state and changes (`git/status`), a file's text to show
 * (`files/read`), one file's diff (`git/diff`), its Git's operations (`git/actions.ts`) and what
 * changes in it (`files/changed`, through the page's `ProjectWatch`). Paths are the project's own ('' is the
 * project); a failed call reads as "nothing here" where a page can go on without it.
 */
import type { DiffFile } from '@localix-code/contracts'
import { diffOfText } from '@localix-code/core'
import type {
  FilesChangedNotification,
  FilesListResult,
  GitStatusResult,
} from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'
import { gitOf } from './git/actions.ts'
import { filesOf } from './project-files.ts'
import type { ProjectWatch } from './project-watch.ts'

export type FileEntry = FilesListResult['entries'][number]
export type GitFile = GitStatusResult['files'][number]

/** A listed folder: its entries, whether the daemon cut it short, whether it could not be read. */
export interface FolderState {
  readonly entries: readonly FileEntry[] | undefined
  readonly truncated: boolean
  readonly failed: boolean
}

/** The project's Git: whether it is a repository, its branch, and the changed files. */
export interface GitStatus {
  readonly repository: boolean
  readonly branch: string | null
  readonly files: readonly GitFile[]
}

/** A file to show: its text, or one line on why there is none. */
export type Shown = { readonly text: string } | { readonly note: string }

export const NO_GIT: GitStatus = { repository: false, branch: null, files: [] }

const record = (answer: unknown): Record<string, unknown> =>
  typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {}

/** A `files/list` answer as a folder's state. */
export function folderOf(answer: unknown): FolderState {
  const read = record(answer)
  const entries = Array.isArray(read['entries']) ? (read['entries'] as FileEntry[]) : []
  return { entries, truncated: read['truncated'] === true, failed: false }
}

/** A `git/status` answer; outside a repository, none. */
export function statusOf(answer: unknown): GitStatus {
  const read = record(answer)
  return {
    repository: read['repository'] === true,
    branch: typeof read['branch'] === 'string' ? read['branch'] : null,
    files: Array.isArray(read['files']) ? (read['files'] as GitFile[]) : [],
  }
}

/** What `files/read` gave to show: the text, or why there is none. */
export function shownOf(answer: unknown): Shown {
  const read = record(answer)
  if (typeof read['text'] === 'string') return { text: read['text'] }
  if (read['tooLarge'] === true) return { note: 'This file is too large to show here.' }
  if (read['binary'] === true) return { note: 'This file has no text to show.' }
  return { note: 'This file could not be read.' }
}

/** The path inside `root`, as localixd's calls take it, or null for a path outside it. */
export function insideRoot(root: string, path: string): string | null {
  const base = root.endsWith('/') ? root : `${root}/`
  return path.startsWith(base) ? path.slice(base.length) : null
}

const UNREADABLE: Shown = { note: 'This file could not be read.' }

/** What changed in the project, as localixd told it: folders (none: anything) and its Git. */
export type ProjectChange = Pick<FilesChangedNotification, 'dirs' | 'git'>

/**
 * The readers of one project on one daemon; with `project`, what changes in it is heard
 * (`watch`), and without, nothing is.
 */
export function workspaceOf(request: Request, root: string, project?: ProjectWatch) {
  return {
    root,
    git: gitOf(request, root),
    files: { root, ...filesOf(request, root) },
    watch: (listener: (change: ProjectChange) => void): (() => void) =>
      project?.onChanged((note) => {
        if (note.root === root) listener(note)
      }) ?? (() => undefined),
    list: (dir: string): Promise<FolderState> =>
      request('_ai.localix/files/list', { root, path: dir }).then(folderOf),
    status: (): Promise<GitStatus> =>
      request('_ai.localix/git/status', { root })
        .then(statusOf)
        .catch(() => NO_GIT),
    changes: (): Promise<readonly GitFile[]> =>
      request('_ai.localix/git/status', { root }).then((answer) => statusOf(answer).files),
    read: (path: string): Promise<Shown> =>
      request('_ai.localix/files/read', { root, path })
        .then(shownOf)
        .catch(() => UNREADABLE),
    /** A changed file's diff: the work tree's, or the index's with `staged`. */
    diff: (path: string, staged = false): Promise<DiffFile | null> =>
      request('_ai.localix/git/diff', { root, path, staged }).then((answer) => {
        const text = record(answer)['diff']
        return typeof text === 'string' ? diffOfText(path, text) : null
      }),
  }
}

export type Workspace = ReturnType<typeof workspaceOf>
