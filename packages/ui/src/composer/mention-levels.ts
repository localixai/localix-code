/**
 * The levels of the `@` list, pure: the stack of scopes the person drilled into ("Git ›
 * Commits"), how it moves (drill pushes, back pops, a crumb jumps back to its level, a new `@`
 * resets it), and what a row does with a key: Enter or Tab attaches a row's ref, or opens its level
 * when it has none; → opens the level of any row that has one.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

/** The crumbs below the top, the last the level shown; empty at the top. */
export type Levels = readonly Crumb[]

export type LevelMove =
  | { readonly type: 'drill'; readonly crumb: Crumb }
  | { readonly type: 'back' }
  /** Back to this scope's level (null: the top), if it is on the path. */
  | { readonly type: 'jump'; readonly scope: string | null }
  | { readonly type: 'reset' }

type Moves = {
  readonly [T in LevelMove['type']]: (
    levels: Levels,
    move: Extract<LevelMove, { type: T }>,
  ) => Levels
}

const MOVES: Moves = {
  drill: (levels, move) => [...levels, move.crumb],
  back: (levels) => levels.slice(0, -1),
  jump: (levels, move) => {
    if (move.scope === null) return []
    const at = levels.findIndex((crumb) => crumb.scope === move.scope)
    return at < 0 ? levels : levels.slice(0, at + 1)
  },
  reset: () => [],
}

export function moveLevels(levels: Levels, move: LevelMove): Levels {
  const step = MOVES[move.type] as (levels: Levels, move: LevelMove) => Levels
  return step(levels, move)
}

/** The scope the list asks for: the last level's, or null at the top. */
export const currentScope = (levels: Levels): string | null => levels.at(-1)?.scope ?? null

const ROW_KEYS = ['accept', 'open'] as const
/** `accept`: Enter, Tab or a click; `open`: →. */
export type RowKey = (typeof ROW_KEYS)[number]

export type RowAction = 'attach' | 'drill' | null

/** What a key does to a row: attach its ref, open its level, or nothing. */
export function rowAction(row: Pick<Suggestion, 'ref' | 'scope'>, key: RowKey): RowAction {
  const drills = row.scope !== null
  const attaches = row.ref !== null
  if (key === 'open') return drills ? 'drill' : null
  if (attaches) return 'attach'
  return drills ? 'drill' : null
}

/**
 * The path the breadcrumb shows: the host's crumbs when they are for the level shown (they carry
 * its own names), else the stack as the person drilled it. The top crumb is left out.
 */
export function shownCrumbs(levels: Levels, answered: readonly Crumb[]): readonly Crumb[] {
  const below = answered.filter((crumb) => crumb.scope !== null)
  return below.at(-1)?.scope === currentScope(levels) && below.length > 0 ? below : levels
}
