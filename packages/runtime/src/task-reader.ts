/**
 * What a page reads of the task open (TERM-118 E6.3), on the readers the project's pages use
 * (`workspace.ts`: `shownOf`, `statusOf`, a diff's text read by `diffOfText`): a file the task
 * links to, and the changes on a branch it links to. Each read is for one epoch of the core's open
 * task (`OpenedTask.epoch`): a read begun for another is cancelled when a new one begins, and one
 * that comes back after its epoch passed is said to be stale, never shown. A branch is compared,
 * never switched to: when the work tree is on another branch, the reader says so rather than give
 * that branch's changes as the task's. Why a read failed is a kind; the words are the page's.
 */
import type { DiffFile, TaskLink, TaskView } from '@localix-code/contracts'
import { diffOfText } from '@localix-code/core'
import { RpcError } from '@localix-ai/localixd-sdk'

import type { Request } from './daemon-files.ts'
import { joinRoot } from './git/repos.ts'
import { shownOf, statusOf } from './workspace.ts'
import type { Shown } from './workspace.ts'

const RESOURCE_PROBLEMS = ['missing', 'forbidden', 'unavailable', 'branch_mismatch'] as const
/** Why a link could not be read: gone, not this device's, not readable now, another branch out. */
export type ResourceProblem = (typeof RESOURCE_PROBLEMS)[number]

export type TaskRead<T> =
  | { readonly at: 'read'; readonly value: T }
  | { readonly at: 'failed'; readonly problem: ResourceProblem; readonly current?: string | null }
  /** Its epoch passed while it was read: the page shows another thing now. */
  | { readonly at: 'stale' }

/** A branch's changes: the branch, and each changed file's diff (the first `MOST`). */
export interface BranchChanges {
  readonly branch: string
  readonly files: readonly DiffFile[]
  /** How many changed files there are in all, when more than were read. */
  readonly more: number
}

/** The most files whose diffs one read asks for. */
const MOST = 50

/** The daemon's codes a read can meet: a file not there, a capability the device lacks. */
const PROBLEM_OF: Readonly<Record<number, ResourceProblem>> = {
  [-32002]: 'missing',
  [-32602]: 'missing',
  [-32003]: 'forbidden',
}

const problemOf = (error: unknown): ResourceProblem =>
  error instanceof RpcError ? (PROBLEM_OF[error.code] ?? 'unavailable') : 'unavailable'

type FileLink = Extract<TaskLink, { kind: 'file' }>
type BranchLink = Extract<TaskLink, { kind: 'gitBranch' }>

export interface TaskReader {
  /** A file the task links to, read for `epoch`. */
  readonly file: (task: TaskView, link: FileLink, epoch: number) => Promise<TaskRead<Shown>>
  /** The work tree's changes in the repository a branch link names, while that branch is out. */
  readonly branch: (
    task: TaskView,
    link: BranchLink,
    epoch: number,
  ) => Promise<TaskRead<BranchChanges>>
}

export function taskReader(request: Request): TaskReader {
  let current: { epoch: number; stop: AbortController } | null = null
  /** The signal for a read of `epoch`; a read of an older one is cancelled as this begins. */
  const begin = (epoch: number): AbortSignal | null => {
    if (current !== null && epoch < current.epoch) return null
    if (current !== null && current.epoch !== epoch) current.stop.abort()
    if (current === null || current.epoch !== epoch)
      current = { epoch, stop: new AbortController() }
    return current.stop.signal
  }
  const settle = async <T>(epoch: number, read: (signal: AbortSignal) => Promise<TaskRead<T>>) => {
    const signal = begin(epoch)
    if (signal === null) return { at: 'stale' } as const
    const done = await read(signal).catch((error: unknown): TaskRead<T> => ({
      at: 'failed',
      problem: problemOf(error),
    }))
    return current?.epoch === epoch && !signal.aborted ? done : ({ at: 'stale' } as const)
  }
  return {
    file: (task, link, epoch) =>
      settle(epoch, async (signal) => {
        const answer = await request(
          '_ai.localix/files/read',
          { root: task.root, path: link.path },
          { signal },
        )
        return { at: 'read', value: shownOf(answer) }
      }),
    branch: (task, link, epoch) =>
      settle(epoch, (signal) =>
        branchChanges(request, joinRoot(task.root, link.repo ?? ''), link, signal),
      ),
  }
}

async function branchChanges(
  request: Request,
  repo: string,
  link: BranchLink,
  signal: AbortSignal,
): Promise<TaskRead<BranchChanges>> {
  const status = statusOf(await request('_ai.localix/git/status', { root: repo }, { signal }))
  if (!status.repository) return { at: 'failed', problem: 'missing' }
  if (status.branch !== link.branch) {
    return { at: 'failed', problem: 'branch_mismatch', current: status.branch }
  }
  const changed = status.files.slice(0, MOST)
  const files = await Promise.all(
    changed.map(async (file) => {
      const answer = await request(
        '_ai.localix/git/diff',
        { root: repo, path: file.path, staged: false },
        { signal },
      )
      const text = (answer as { diff?: unknown }).diff
      return typeof text === 'string' ? diffOfText(file.path, text) : null
    }),
  )
  const read = files.filter((file): file is DiffFile => file !== null)
  return {
    at: 'read',
    value: { branch: link.branch, files: read, more: status.files.length - changed.length },
  }
}
