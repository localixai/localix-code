/**
 * Where entries may go in their project's tree, as a desktop editor's tree allows it: never into
 * itself or a folder inside it, never back into the folder it is in, never across projects; and a
 * name the folder already holds is refused with a line that says so. Pure.
 */
import type { DragEntry } from './payload.ts'

export const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const joinPath = (dir: string, name: string): string =>
  dir === '' ? name : `${dir}/${name}`

/** A folder's path without the separators at its end. */
const bare = (path: string): string => path.replace(/[\\/]+$/, '')

/** Whether `path` is `dir` or lies inside it. */
const within = (path: string, dir: string): boolean => path === dir || path.startsWith(`${dir}/`)

/** The entries a drop into `dir` would move: those not in it already, which stay. */
export const goingInto = (entries: readonly DragEntry[], dir: string): DragEntry[] =>
  entries.filter((entry) => parentOf(entry.path) !== dir)

/**
 * Whether `entries` may be put into the folder `dir` ('' for the project) of the project at
 * `root`: each from that project, none the folder itself or one holding it, and at least one not
 * there already (those that are stay where they are).
 */
export function offered(entries: readonly DragEntry[], root: string, dir: string): boolean {
  return (
    goingInto(entries, dir).length > 0 &&
    entries.every(
      (entry) => bare(entry.root) === bare(root) && !(entry.folder && within(dir, entry.path)),
    )
  )
}

/** One move: from where, to where in the folder. */
export interface Move {
  readonly from: string
  readonly to: string
}

/** The moves that put `entries` into `dir`. */
export const movesInto = (entries: readonly DragEntry[], dir: string): Move[] =>
  entries.map((entry) => ({ from: entry.path, to: joinPath(dir, nameOf(entry.path)) }))

/** The line refusing a move whose names `held` already has, or null when none collides. */
export function collision(
  moves: readonly Move[],
  held: ReadonlySet<string>,
  dir: string,
): string | null {
  const taken = moves.map((move) => nameOf(move.to)).filter((name) => held.has(name))
  if (taken.length === 0) return null
  const where = dir === '' ? 'the project' : `'${nameOf(dir)}'`
  const first = taken[0] ?? ''
  return taken.length === 1
    ? `'${first}' is already in ${where}.`
    : `'${first}' and ${taken.length - 1} more are already in ${where}.`
}

/** The question a move asks once: "Move 'a.ts' into 'src'?" */
export function moveQuestion(entries: readonly DragEntry[], dir: string): string {
  const what =
    entries.length === 1 ? `'${nameOf(entries[0]?.path ?? '')}'` : `${entries.length} items`
  return `Move ${what} into ${dir === '' ? 'the project' : `'${nameOf(dir)}'`}?`
}

/** A path typed at a shell prompt: quoted when it holds anything a shell reads. */
export function shellQuoted(path: string): string {
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`
}
