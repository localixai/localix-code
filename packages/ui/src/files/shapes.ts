/**
 * What the files and Git parts draw, as localixd answers it (`files/list`, `git/status`). The ui
 * takes no SDK, so these are the shapes it reads; the SDK's own types fit them.
 */

/** One entry of a listed folder. */
export interface FileEntry {
  readonly name: string
  /** `file`, `dir`, `link` or `other`; another kind reads as `other`. */
  readonly kind: string
  readonly size?: number
}

/** Lines added and removed on one side of a change. */
export interface LineCounts {
  readonly added: number
  readonly removed: number
}

/** A file's state on one side of Git: `modified`, `added`, `untracked`... */
export type GitState = string

/** A changed file, by its path in the repository. */
export interface GitFile {
  readonly path: string
  /** Where a renamed or copied file came from. */
  readonly from?: string
  /** Its state in the index (staged). */
  readonly index: GitState
  /** Its state in the work tree. */
  readonly worktree: GitState
  readonly staged?: LineCounts
  readonly changed?: LineCounts
}
