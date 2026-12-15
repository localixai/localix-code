/**
 * A project's Git through localixd, for every Git view: `read` asks the status (with each file's
 * lines), the branches and the log and builds the shared state (`@localix-code/core`); `run` asks
 * one operation (a discard to the person's trash, so it can be taken back; Commit Tracked as
 * `all`), its refusal worded for the failure block (`@localix-code/core`). Nothing here holds state: the view keeps what it showed.
 */

import type { GitFailure as Failure, GitOp, GitState as State, Refusal } from '@localix-code/core'
import { bareState, failure, refused, stateOf } from '@localix-code/core'

import type { Request } from '../daemon-files.ts'
import { describeError } from '../log.ts'

/** How many commits a read takes of the log: the last one is the one Amend and Undo name. */
const LOG = 1

/** Each operation's title in a failure ("Commit failed"). */
const TITLES: Readonly<Record<GitOp['op'], string>> = {
  stage: 'Stage',
  'stage-all': 'Stage',
  unstage: 'Unstage',
  'unstage-all': 'Unstage',
  discard: 'Discard',
  'discard-all': 'Discard',
  commit: 'Commit',
  checkout: 'Checkout',
  'new-branch': 'New branch',
  'undo-commit': 'Undo commit',
  fetch: 'Fetch',
  pull: 'Pull',
  push: 'Push',
  init: 'Initialize',
}

type Asked = { readonly method: string; readonly params: object }

const these = (paths: readonly string[]) => ({ paths: [...paths] })
const bare = (method: string) => (): Asked => ({ method, params: {} })

/** What localixd is asked for each operation. */
const ASKS: { readonly [K in GitOp['op']]: (op: GitOp & { readonly op: K }) => Asked } = {
  stage: (op) => ({ method: 'stage', params: these(op.paths) }),
  unstage: (op) => ({ method: 'unstage', params: these(op.paths) }),
  discard: (op) => ({ method: 'discard', params: { ...these(op.paths), trash: true } }),
  'stage-all': () => ({ method: 'stage', params: { all: true } }),
  'unstage-all': () => ({ method: 'unstage', params: { all: true } }),
  'discard-all': () => ({ method: 'discard', params: { all: true, trash: true } }),
  commit: (op) => ({
    method: 'commit',
    params: {
      amend: op.amend,
      all: op.tracked,
      ...(op.message === '' ? {} : { message: op.message }),
    },
  }),
  checkout: (op) => ({ method: 'checkout', params: { branch: op.branch } }),
  'new-branch': (op) => ({ method: 'branch', params: { branch: op.branch } }),
  'undo-commit': bare('uncommit'),
  fetch: bare('fetch'),
  pull: bare('pull'),
  push: bare('push'),
  init: bare('init'),
}

const askOf = (op: GitOp): Asked => (ASKS[op.op] as (op: GitOp) => Asked)(op)

/** The refusals of a read that leave the panel bare: no repository, or no Git on the machine. */
const BARE: Readonly<Record<string, State['repo']>> = {
  'not-a-repository': 'none',
  'no-git': 'no-git',
}

/** The refusals of a read that are no state of Git's: localixd not reached yet (the page is
 *  still connecting), so the panel keeps what it shows and reads again once it is. */
const NOT_YET: Readonly<Record<string, true>> = { unreached: true }

/** Whether `name` may be a branch's: not empty, not an option, no space or control character. */
export const branchName = (name: string): boolean =>
  name !== '' && !name.startsWith('-') && !/[\s\p{Cc}]/u.test(name)

/** What localixd said of a refused request: its `GitRefusal`, else its words. */
function refusalOf(error: unknown): Refusal {
  const data = (error as { readonly data?: unknown } | null)?.data
  const kind = typeof data === 'object' && data !== null ? (data as Partial<Refusal>).kind : null
  if (typeof kind === 'string') return data as Refusal
  const code = (error as { readonly code?: unknown } | null)?.code
  return { kind: code === undefined ? 'unreached' : 'failed', message: describeError(error) }
}

export function gitOf(request: Request, root: string) {
  // The SDK types each method's params; the table above builds them by name.
  const ask = (method: string, params: object): Promise<unknown> =>
    (request as (method: string, params: unknown) => Promise<unknown>)(
      `_ai.localix/git/${method}`,
      {
        root,
        ...params,
      },
    )
  return {
    root,
    /** The repository's state now, numbered `seq` so a view drops an older answer; none while
     *  localixd is not reached, which is no failure of Git's (the page is still connecting). */
    read: async (seq: number): Promise<State | null> => {
      try {
        const status = await request('_ai.localix/git/status', { root, counts: true })
        // A folder in no repository is answered, not refused: the view says so, never a head.
        if (!status.repository) return bareState('none', seq)
        const [branches, log] = await Promise.all([
          request('_ai.localix/git/branches', { root }).catch(() => null),
          status.head === undefined
            ? Promise.resolve(null)
            : request('_ai.localix/git/log', { root, limit: LOG }).catch(() => null),
        ])
        return stateOf(status, branches, log?.commits ?? [], seq)
      } catch (error) {
        const said = refusalOf(error)
        if (NOT_YET[said.kind]) return null
        const repo = BARE[said.kind]
        if (repo !== undefined) return bareState(repo, seq)
        return { ...bareState('ok', seq), error: refused('Status', said) }
      }
    },
    /** Asks `op`; none when it was done, else why not, worded for the failure block. */
    run: async (op: GitOp): Promise<Failure | null> => {
      const title = TITLES[op.op]
      if (op.op === 'new-branch' && !branchName(op.branch.trim())) {
        return failure(title, `fatal: \`${op.branch}\` cannot be a branch's name`)
      }
      const { method, params } = askOf(
        op.op === 'new-branch' ? { ...op, branch: op.branch.trim() } : op,
      )
      try {
        await ask(method, params)
        return null
      } catch (error) {
        return refused(title, refusalOf(error))
      }
    },
  }
}

export type Git = ReturnType<typeof gitOf>
