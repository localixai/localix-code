/**
 * What moved in a project since a view last read it: each change the project tells is counted, with
 * the folders it named, so a view that draws several changes at once still knows every folder of
 * them, and reads only those again.
 */
import { within } from '../drag/rules.ts'

/** What changed in the project, as the host heard it: its folders (none: anything) and its Git. */
export interface ProjectChange {
  readonly dirs: readonly string[] | null
  readonly git: boolean
}

export interface ProjectMoves {
  /** How many changes were told. */
  readonly at: number
  /** The last change that named no folders: anything may be another since. */
  readonly anything: number
  /** The last change that named each folder, of those after `anything`. */
  readonly dirs: ReadonlyMap<string, number>
}

export const STILL: ProjectMoves = { at: 0, anything: 0, dirs: new Map() }

/** Something changed, nobody knows where. */
export const ANYTHING: ProjectChange = { dirs: null, git: true }

export function moved(now: ProjectMoves, change: ProjectChange): ProjectMoves {
  const at = now.at + 1
  if (change.dirs === null) return { at, anything: at, dirs: new Map() }
  const dirs = new Map(now.dirs)
  for (const dir of change.dirs) dirs.set(dir, at)
  return { ...now, at, dirs }
}

/**
 * The folders of `read` that may be another since the change `since`. One below a folder named
 * counts too: a folder moved in or replaced whole is told by the folder that holds it alone.
 */
export function movedOf(moves: ProjectMoves, since: number, read: readonly string[]): string[] {
  if (moves.anything > since) return [...read]
  const named = [...moves.dirs].flatMap(([dir, at]) => (at > since ? [dir] : []))
  return read.filter((dir) => named.some((one) => one === '' || within(dir, one)))
}
