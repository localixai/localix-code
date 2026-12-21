/**
 * A project's Git when its folder holds several repositories (`api/`, `web/`): the Git view shows
 * one at a time, named first in its band, the others in its menu. The repositories are the ones
 * localixd lists under the project (`git/repositories`, `''` the project itself), listed again at
 * each read. The one shown
 * is the person's pick, else the project's own, else the first with changes, else the first. A
 * project with no repository below it (one inside a repository, or none) is read at its folder.
 *
 * Paths given in and out are the project's own; each call goes to the repository that holds the
 * path, at the path inside it (`where`).
 */
import type {
  GitFailure as Failure,
  GitOp,
  GitRepo as Repo,
  GitState as State,
} from '@localix-code/core'

import type { Request } from '../daemon-files.ts'
import type { Git } from './actions.ts'
import { gitOf } from './actions.ts'

/** The folder `folder` of the project at `root`; `''` is the project. */
export const joinRoot = (root: string, folder: string): string =>
  folder === '' ? root : `${root.replace(/\/+$/, '')}/${folder}`

/** A repository's name in the band: its folder's last part, the project's own for `''`. */
const nameOf = (root: string, folder: string): string =>
  (folder === '' ? root : folder).split('/').findLast((part) => part !== '') ?? folder

/** The repository of `folders` that holds `path` (the deepest one), and the path inside it. */
export function where(
  folders: readonly string[],
  path: string,
): { readonly folder: string; readonly path: string } {
  const holds = (folder: string) =>
    folder === '' || path === folder || path.startsWith(`${folder}/`)
  const folder = folders
    .filter(holds)
    .reduce((deepest, each) => (each.length > deepest.length ? each : deepest), '')
  return { folder, path: folder === '' ? path : path.slice(folder.length + 1) }
}

/** The repository to show of `repos`: the pick, the project's own, one with changes, the first. */
export function shownOf(repos: readonly Repo[], picked: string | null): string {
  const has = (folder: string | null) => repos.some((repo) => repo.folder === folder)
  if (picked !== null && has(picked)) return picked
  if (has('')) return ''
  return (repos.find((repo) => repo.changes > 0) ?? repos[0])?.folder ?? ''
}

export function projectGit(request: Request, root: string) {
  let folders: readonly string[] = []
  let picked: string | null = null
  let at = ''
  const each = new Map<string, Git>()
  const gitAt = (folder: string): Git => {
    const known = each.get(folder)
    if (known !== undefined) return known
    const made = gitOf(request, joinRoot(root, folder))
    each.set(folder, made)
    return made
  }
  const summary = async (folder: string): Promise<Repo> => {
    // Asked as the repository's own read asks it, so the two at once are one call.
    const status = await request('_ai.localix/git/status', {
      root: joinRoot(root, folder),
      counts: true,
    }).catch(() => null)
    const name = nameOf(root, folder)
    return { folder, name, branch: status?.branch ?? null, changes: status?.files.length ?? 0 }
  }
  /** The repositories listed again; the one shown kept while it is still there. */
  const list = async (): Promise<readonly string[]> => {
    folders = await request('_ai.localix/git/repositories', { root }).then(
      // A daemon that answers no list (one older than the call) is a project read at its folder.
      (answer) => (Array.isArray(answer?.repositories) ? answer.repositories : []),
      () => [],
    )
    if (!folders.includes(at)) {
      const wanted = picked !== null && folders.includes(picked) ? picked : null
      at = wanted ?? (folders.includes('') ? '' : (folders[0] ?? ''))
    }
    return folders
  }
  return {
    root,
    /** The state of the repository shown, with the others when there are several. */
    read: async (seq: number): Promise<State | null> => {
      await list()
      const repos = folders.length < 2 ? [] : await Promise.all(folders.map(summary))
      if (repos.length > 0) at = shownOf(repos, picked)
      const state = await gitAt(at).read(seq)
      if (state === null) return null
      return { ...state, ...(repos.length > 0 ? { repos } : {}), ...(at === '' ? {} : { at }) }
    },
    /** Asks `op` of the repository shown. */
    run: (op: GitOp): Promise<Failure | null> => gitAt(at).run(op),
    /** Shows the repository at `folder` from the next read on. */
    pick: (folder: string): void => {
      picked = folder
      if (folders.includes(folder)) at = folder
    },
    /** The repositories under the project, listed again; none outside one. */
    list,
    /** The folder of the repository shown; `''` the project. */
    at: (): string => at,
  }
}

export type ProjectGit = ReturnType<typeof projectGit>
