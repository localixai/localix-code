/**
 * A host's Git, however it reads it (the app's window tells it, VS Code's Git extension gives a
 * HEAD), as the chips' `GitView`, by one rule: a branch is named or none (detached), HEAD's
 * commit is text, the commits to push and pull are whole and never below 0, and the lines added
 * and taken away are unsaid when the host did not count them.
 */
import type { GitView } from './state.ts'

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null

/** `GitView` of what a host read, each field checked. */
export function gitViewOf(given: Readonly<Record<string, unknown>>): GitView {
  const { branch, head } = given
  return {
    branch: typeof branch === 'string' && branch !== '' ? branch : null,
    head: typeof head === 'string' ? head : '',
    ahead: count(given['ahead']) ?? 0,
    behind: count(given['behind']) ?? 0,
    added: count(given['added']),
    removed: count(given['removed']),
  }
}
