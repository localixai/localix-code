//! The pills over the composer, pure: the project's branch and its uncommitted changes, as the
//! host tells them (`sources.git`: the branch, else HEAD's commit; the local branches, newest
//! first; the lines added and taken away, when all were counted). The branch pill opens the
//! window's menu of branches (a switch, or a new one, done as the side's Git view does it); the
//! changes pill shows them in the side's Git, where each file opens its comparison.
/** An entry of the window's own menu (the pages' kit draws it): an item to pick, or a line. */
export type MenuItem =
  | { readonly label: string; readonly run: () => void; readonly marked?: boolean }
  | { readonly line: true }

/** The project's Git as the chat reads it from the host. */
export interface Git {
  readonly branch: string | null
  readonly head: string
  readonly branches: readonly string[]
  readonly added: number | null
  readonly removed: number | null
}

/** What the host's `sources.git` may hold, each field checked before it is read. */
interface Told {
  readonly branch?: unknown
  readonly head?: unknown
  readonly branches?: unknown
  readonly added?: unknown
  readonly removed?: unknown
}

/** An operation of the project's Git the branch menu asks the side to do. */
export type GitOp = { readonly op: 'checkout'; readonly branch: string } | { readonly op: 'new-branch' }

/** The pills' faces: the branch's and, when files changed, the changes'. */
export interface Pills {
  readonly branch: { readonly label: string; readonly tip: string }
  readonly changes: {
    readonly count: number
    readonly added: number | null
    readonly removed: number | null
    readonly tip: string
  } | null
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const lines = (count: number) => Number.isFinite(count) && count >= 0 ? Math.floor(count) : null

/** What the host told of the project's Git, each part checked; none where it is no repository. */
export function readGit(given: unknown): Git | null {
  if (!given || typeof given !== 'object') return null
  const git: Told = given
  return {
    branch: typeof git.branch === 'string' && git.branch ? git.branch : null,
    head: typeof git.head === 'string' ? git.head : '',
    branches: Array.isArray(git.branches)
      ? git.branches.filter((name): name is string => typeof name === 'string' && name !== '') : [],
    added: typeof git.added === 'number' ? lines(git.added) : null,
    removed: typeof git.removed === 'number' ? lines(git.removed) : null,
  }
}

/** The two pills' faces: the branch's (its name, else the commit) and the changes' (none when
 *  nothing changed); none at all where the folder is no repository. */
export function pillsOf(git: Git | null, count: number): Pills | null {
  if (!git) return null
  const label = git.branch ?? git.head ?? ''
  const where = git.branch ? `Branch ${git.branch}` : `Detached at ${git.head}`
  const counted = git.added !== null && git.removed !== null
    ? `, ${plural(git.added, 'line')} added, ${git.removed} removed` : ''
  return {
    branch: { label, tip: `${where}: switch branches` },
    changes: count > 0 ? {
      count, added: git.added, removed: git.removed,
      tip: `${plural(count, 'changed file')}${counted}: show ${count === 1 ? 'it' : 'them'} in Git`,
    } : null,
  }
}

/** The branch pill's menu: each branch, the current one checked; then New Branch, which asks
 *  its name in the window's dialog. `act` does an operation in the side's words. */
export function branchMenu(git: Git, act: (op: GitOp) => unknown): MenuItem[] {
  const branches: MenuItem[] = git.branches.map((name) => ({
    label: name, marked: name === git.branch,
    run: () => { if (name !== git.branch) act({ op: 'checkout', branch: name }) },
  }))
  const entries: (MenuItem | null)[] = [...branches, branches.length ? { line: true } : null,
    { label: 'New Branch…', run: () => act({ op: 'new-branch' }) }]
  return entries.filter((entry): entry is MenuItem => Boolean(entry))
}
