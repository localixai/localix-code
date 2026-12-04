/**
 * A host's workspace as the `Window:` lines of an agent's listing: the project's folders, its Git
 * (the branch or the commit it is detached at, how far from its upstream, how many files are
 * uncommitted, worded as the app says its own) and the problems the editor knows. Each line has
 * a key of its own that is always there, so `since` says one again only when it changed.
 */
import type { GitView, WorkspaceView } from '@localix-code/contracts'
import { WINDOW_LISTING } from '@localix-code/contracts'

import { plural } from '../mentions/labels.ts'
import type { Entry } from './listing.ts'

const files = (n: number) =>
  n === 0 ? 'nothing uncommitted' : n === 1 ? '1 file uncommitted' : `${n} files uncommitted`

/** A repository's state in a line; none read: not a repository. */
export function gitWords(git: GitView | null, changed: number): string {
  if (git === null) return 'not a repository'
  const head =
    git.branch !== null
      ? `on ${git.branch}`
      : git.head === ''
        ? 'no commit yet'
        : `detached at ${git.head.slice(0, 7)}`
  const far = [
    ...(git.ahead > 0 ? [`${git.ahead} ahead`] : []),
    ...(git.behind > 0 ? [`${git.behind} behind`] : []),
  ]
  return [head, ...far, files(changed)].join(', ')
}

const line = (key: string, words: string): Entry => ({
  section: WINDOW_LISTING.window,
  key: `window:${key}`,
  line: `${key}: ${words}`,
})

/** The `Window:` entries of `view`. */
export function workspaceEntries(view: WorkspaceView): readonly Entry[] {
  const folders = view.folders.map((folder) => `${folder.name} (${folder.path})`).join('; ')
  const { errors, warnings } = view.problems
  return [
    line('project', folders === '' ? 'no folder open' : folders),
    line('git', gitWords(view.git, view.changes)),
    line('problems', `${plural(errors, 'error')}, ${plural(warnings, 'warning')}`),
  ]
}
