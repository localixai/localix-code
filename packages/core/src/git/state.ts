/**
 * A project's Git state (`@localix-code/view/git`) built from localixd's answers, as the desktop's
 * host builds it (`apps/desktop/src/git/status.rs`, `read.rs`): each file in the group its index
 * and work-tree marks say (a conflict, staged, a change; an ignored file in none), the branch or a
 * detached head, the branches, and the last commit, pushed only when the branch is level with
 * its upstream. Pure: the runtime reads localixd (`packages/runtime/src/git/actions.ts`).
 */
import type { GitBranchesResult, GitLogResult, GitStatusResult } from '@localix-ai/localixd-sdk'
import type { Entry, State, Status } from '@localix-code/view/git'

/** The most files of all groups told; past them, their count. */
const TOLD = 500
/** The most branches a branch menu lists. */
const BRANCHES = 30

type File = GitStatusResult['files'][number]
type Lines = { readonly added: number; readonly removed: number } | undefined

const LETTERS: Readonly<Record<string, Status>> = {
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  'type-changed': 'T',
}

/** A mark's letter in a group; none when the file is unchanged on that side. */
const letter = (mark: string): Status | null =>
  mark === 'unmodified' ? null : (LETTERS[mark] ?? 'M')

const entry = (file: File, status: Status, lines: Lines): Entry => ({
  path: file.path,
  from: status === 'R' || status === 'C' ? (file.from ?? null) : null,
  status,
  picture: null,
  added: lines?.added ?? null,
  removed: lines?.removed ?? null,
})

const byPath = (a: Entry, b: Entry) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

function grouped(files: readonly File[]) {
  const conflicts: Entry[] = []
  const staged: Entry[] = []
  const changes: Entry[] = []
  for (const file of files) {
    const marks = [file.index, file.worktree]
    if (marks.includes('ignored')) continue
    if (marks.includes('conflicted')) conflicts.push(entry(file, '!', undefined))
    else if (marks.includes('untracked')) changes.push(entry(file, 'U', file.changed))
    else {
      const index = letter(file.index)
      const tree = letter(file.worktree)
      if (index !== null) staged.push(entry(file, index, file.staged))
      if (tree !== null) changes.push(entry(file, tree, file.changed))
    }
  }
  return {
    conflicts: conflicts.toSorted(byPath),
    staged: staged.toSorted(byPath),
    changes: changes.toSorted(byPath),
  }
}

/** Each group cut so that all together hold at most `TOLD`; the rest is `more`. */
function told(groups: ReturnType<typeof grouped>) {
  let left = TOLD
  const cut = (entries: Entry[]) => {
    const kept = entries.slice(0, Math.max(0, left))
    left -= kept.length
    return kept
  }
  const all = groups.conflicts.length + groups.staged.length + groups.changes.length
  const kept = {
    conflicts: cut(groups.conflicts),
    staged: cut(groups.staged),
    changes: cut(groups.changes),
  }
  return { ...kept, more: all - Math.min(all, TOLD) }
}

const OPERATIONS = new Set(['merge', 'rebase', 'cherry-pick', 'revert'])

/** What of localixd's status the state reads; `branch` absent is a detached head. */
type Read = Pick<
  GitStatusResult,
  'head' | 'upstream' | 'ahead' | 'behind' | 'files' | 'operation' | 'remote'
> & { readonly branch?: string | undefined }

type Branches = Pick<GitBranchesResult, 'current' | 'branches'> | null
type Commits = GitLogResult['commits']

/** The state of a repository localixd read: its status, branches (none when unread) and log. */
export function stateOf(status: Read, branches: Branches, commits: Commits, seq: number): State {
  const groups = told(grouped(status.files))
  const last = status.head === undefined ? undefined : commits[0]
  const operation = status.operation !== undefined && OPERATIONS.has(status.operation)
  return {
    ...EMPTY,
    seq,
    branch: status.branch ?? null,
    head: status.head ?? null,
    detached: status.branch === undefined,
    upstream: status.upstream ?? null,
    ahead: status.ahead,
    behind: status.behind,
    remote: status.remote !== undefined,
    operation: operation ? (status.operation as State['operation']) : null,
    lastCommit:
      last === undefined
        ? null
        : { summary: last.subject, pushed: status.upstream !== undefined && status.ahead === 0 },
    branches: (branches?.branches ?? [])
      .slice(0, BRANCHES)
      .map((branch) => ({ name: branch.name, current: branch.name === branches?.current })),
    ...groups,
  }
}

const EMPTY: State = {
  seq: 0,
  repo: 'ok',
  branch: null,
  head: null,
  detached: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  remote: false,
  operation: null,
  lastCommit: null,
  branches: [],
  conflicts: [],
  staged: [],
  changes: [],
  more: 0,
  busy: null,
  error: null,
}

/** A state with nothing in it: no repository, Git missing, or one whose status failed. */
export const bareState = (repo: State['repo'], seq: number): State => ({ ...EMPTY, repo, seq })
