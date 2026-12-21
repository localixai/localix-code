/**
 * A project read through localixd, for the pages that show it (the phone, the web): a folder's
 * entries (`files/list`), the Git state and changes (`git/status`), a file's text to show
 * (`files/read`), one file's diff (`git/diff`), its Git's operations (`git/actions.ts`) and what
 * changes in it (`files/changed`, through the page's `ProjectWatch`). Paths are the project's own ('' is the
 * project); a failed call reads as "nothing here" where a page can go on without it. A project
 * that holds several repositories (`git/repos.ts`) is read in each: the Git view and the status
 * bar show the one picked, the tree marks the changes of all, a file's diff is its own one's.
 */
import type { DiffFile } from '@localix-code/contracts'
import { diffOfText } from '@localix-code/core'
import type {
  FilesChangedNotification,
  FilesListResult,
  GitStatusResult,
} from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'
import { joinRoot, projectGit, where } from './git/repos.ts'
import { keptReads } from './kept-reads.ts'
import { filesOf, fileTarget } from './project-files.ts'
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
export function workspaceOf(daemon: Request, root: string, project?: ProjectWatch) {
  // The Git reads of every reader go through one keeper (`kept-reads.ts`): a change asks again
  // only the repositories it touched, once for all the readers.
  const kept = keptReads(daemon, root)
  const request = kept.request
  const git = projectGit(request, root)
  const statusAt = (folder: string): Promise<GitStatus> =>
    // Asked as every reader asks it (with its lines counted), so a read at once is one call.
    request('_ai.localix/git/status', { root: joinRoot(root, folder), counts: true }).then(statusOf)
  /** The changes of `folder`'s repository, at their paths in the project. */
  const changesAt = (folder: string): Promise<readonly GitFile[]> =>
    statusAt(folder).then(({ files }) =>
      folder === ''
        ? files
        : files.map((file) => ({
            ...file,
            path: `${folder}/${file.path}`,
            ...(file.from === undefined ? {} : { from: `${folder}/${file.from}` }),
          })),
    )
  return {
    root,
    git,
    files: { root, ...filesOf(request, root) },
    // A connection made is a change of anything: a read made before it found nothing to read.
    watch: (listener: (change: ProjectChange) => void): (() => void) => {
      if (project === undefined) return () => undefined
      // What is kept is dropped before the listener reads: it then reads what changed anew.
      const told = (change: ProjectChange) => {
        kept.changed(change)
        listener(change)
      }
      kept.watched(true)
      const stops = [
        project.onChanged((note) => {
          if (note.root !== root) return
          // A watch localixd dropped tells no more changes: nothing kept is trusted after it.
          if (note.dropped === true) kept.lost()
          told(note)
        }),
        project.onReached(() => {
          kept.found()
          told({ dirs: null, git: true })
        }),
        () => kept.watched(false),
      ]
      let stopped = false
      return () => {
        if (stopped) return
        stopped = true
        for (const stop of stops) stop()
      }
    },
    list: (dir: string): Promise<FolderState> =>
      request('_ai.localix/files/list', { root, path: dir }).then(folderOf),
    status: (): Promise<GitStatus> =>
      git
        .list()
        .then(() => statusAt(git.at()))
        .catch(() => NO_GIT),
    changes: async (): Promise<readonly GitFile[]> => {
      const folders = await git.list()
      if (folders.length < 2) return changesAt(git.at())
      const each = await Promise.all(folders.map((folder) => changesAt(folder).catch(() => [])))
      return each.flat()
    },
    read: (path: string): Promise<Shown> =>
      request('_ai.localix/files/read', fileTarget(root, path))
        .then(shownOf)
        .catch(() => UNREADABLE),
    /** A changed file's diff: the work tree's, or the index's with `staged`. */
    diff: async (path: string, staged = false): Promise<DiffFile | null> => {
      const inside = where(await git.list(), path)
      const at = joinRoot(root, inside.folder)
      return request('_ai.localix/git/diff', { root: at, path: inside.path, staged }).then(
        (answer) => {
          const text = record(answer)['diff']
          return typeof text === 'string' ? diffOfText(path, text) : null
        },
      )
    },
  }
}

export type Workspace = ReturnType<typeof workspaceOf>
