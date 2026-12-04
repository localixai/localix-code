//! The project's Git as the window tells it (`sources.git`: the branch, else HEAD's commit; the
//! commits to push and pull; the local branches, newest first; the lines added and taken away,
//! when all were counted), each part checked, and the branch chip's menu of it: each branch, the
//! current one checked, then New Branch… (asked in the window's dialog), done as the side's Git
//! view does them.
import type { GitView } from '@localix-code/contracts'

/** The chips' Git and the branches the app's menu lists. */
export interface AppGit {
  readonly view: GitView
  readonly branches: readonly string[]
}

/** An entry of the window's own menu (the pages' kit draws it): an item to pick, or a line. */
export type MenuEntry =
  | { readonly label: string; readonly run: () => void; readonly marked?: boolean }
  | { readonly line: true }

/** An operation of the project's Git the menu asks the side to do. */
export type GitOp = { readonly op: 'checkout'; readonly branch: string } | { readonly op: 'new-branch' }

type Told = Readonly<Record<string, unknown>>

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null

/** What the window told of the project's Git; null where the folder is no repository. */
export function readGit(given: unknown): AppGit | null {
  if (!given || typeof given !== 'object' || Array.isArray(given)) return null
  const git = given as Told
  return {
    view: {
      branch: typeof git.branch === 'string' && git.branch ? git.branch : null,
      head: typeof git.head === 'string' ? git.head : '',
      ahead: count(git.ahead) ?? 0,
      behind: count(git.behind) ?? 0,
      added: count(git.added),
      removed: count(git.removed),
    },
    branches: Array.isArray(git.branches)
      ? git.branches.filter((name): name is string => typeof name === 'string' && name !== '')
      : [],
  }
}

/** The branch chip's menu: each branch, the current one checked, a line, then New Branch…. */
export function branchMenu(git: AppGit, act: (op: GitOp) => void): MenuEntry[] {
  const current = git.view.branch
  const branches: MenuEntry[] = git.branches.map((name) => ({
    label: name,
    marked: name === current,
    run: () => {
      if (name !== current) act({ op: 'checkout', branch: name })
    },
  }))
  const line: MenuEntry[] = branches.length > 0 ? [{ line: true }] : []
  return [...branches, ...line, { label: 'New Branch…', run: () => act({ op: 'new-branch' }) }]
}
