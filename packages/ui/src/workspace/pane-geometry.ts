/**
 * Where a tab's panes lie (`pane-tree.ts`; ported from the former Mac app, branch
 * `archive/old-apps`, `apps/desktop/src/layout/geometry.rs`): each pane its rectangle in the tab's
 * room, a line between two; the pane beside one on a side (the one alongside it most, nothing
 * wrapping round the tab's edge); the dividers between them; and the divider an arrow moves. Pure.
 */
import type { PaneBranch, PaneTree } from './pane-tree.ts'
import { branchAt, isLeaf, pathTo, span } from './pane-tree.ts'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export type Side = 'left' | 'right' | 'up' | 'down'

/** The least a pane of a split keeps each way, and the line between two, in points. */
export const PANE_LEAST = 190
export const PANE_GAP = 1

const isAcross = (side: Side): boolean => side === 'left' || side === 'right'
const isForward = (side: Side): boolean => side === 'right' || side === 'down'

const start = (rect: Rect, across: boolean) => (across ? rect.x : rect.y)
const length = (rect: Rect, across: boolean) => (across ? rect.w : rect.h)

/** `rect` with its place and its length along the way `across` names changed. */
const along = (rect: Rect, across: boolean, at: number, size: number): Rect =>
  across ? { ...rect, x: at, w: size } : { ...rect, y: at, h: size }

/** The room a branch laid in `room` has for its children, its lines left out. */
const freeOf = ({ across, kids }: PaneBranch, room: Rect): number =>
  Math.max(0, length(room, across) - PANE_GAP * (kids.length - 1))

/** A branch's children, each with its rectangle in `room`, a line between two. */
function placed(branch: PaneBranch, room: Rect) {
  const { across, kids, shares } = branch
  const free = freeOf(branch, room)
  let at = start(room, across)
  return kids.map((kid, i) => {
    const rect = along(room, across, at, free * (shares[i] ?? 0))
    at += length(rect, across) + PANE_GAP
    return { kid, rect }
  })
}

/** Each pane of `tree` with its rectangle in `room`. */
export const laidOut = (tree: PaneTree, room: Rect): [string, Rect][] =>
  isLeaf(tree)
    ? [[tree.leaf, room]]
    : placed(tree, room).flatMap(({ kid, rect }) => laidOut(kid, rect))

/** A divider as it is drawn: where its line lies, and what its branch gives the two beside it. */
export interface Divider {
  readonly path: readonly number[]
  /** The child it stands before. */
  readonly at: number
  readonly across: boolean
  /** Its line between the two children. */
  readonly line: Rect
  /** The branch's room for its children, its lines left out. */
  readonly free: number
  /** The shares of the children before the one before it, and of the two beside it. */
  readonly before: number
  readonly first: number
  readonly pair: number
  /** The least each of the two beside it keeps, in points: its panes' least along the way. */
  readonly leastFirst: number
  readonly leastSecond: number
}

/** The least `tree` keeps along one way: its panes' leasts side by side, and the lines between. */
export const leastOf = (tree: PaneTree, across: boolean): number => {
  const panes = span(tree, across)
  return panes * PANE_LEAST + (panes - 1) * PANE_GAP
}

/** Every divider of `tree` laid in `room`, each with the branch it moves. */
export function dividersOf(tree: PaneTree, room: Rect, path: readonly number[] = []): Divider[] {
  if (isLeaf(tree)) return []
  const { across, kids, shares } = tree
  const free = freeOf(tree, room)
  let before = 0
  return placed(tree, room).flatMap(({ kid, rect }, i) => {
    const inner = dividersOf(kid, rect, [...path, i])
    const share = shares[i] ?? 0
    const next = shares[i + 1]
    const line = along(room, across, start(rect, across) + length(rect, across), PANE_GAP)
    const mine: Divider[] =
      next === undefined
        ? []
        : [
            {
              path,
              at: i + 1,
              across,
              line,
              free,
              before,
              first: share,
              pair: share + next,
              leastFirst: leastOf(kid, across),
              leastSecond: leastOf(kids[i + 1] ?? kid, across),
            },
          ]
    before += share
    return [...inner, ...mine]
  })
}

/** How far two rectangles lie alongside each other, across the way `across` names. */
function alongside(a: Rect, b: Rect, across: boolean): number {
  const from = Math.max(start(a, !across), start(b, !across))
  const to = Math.min(
    start(a, !across) + length(a, !across),
    start(b, !across) + length(b, !across),
  )
  return Math.max(0, to - from)
}

/**
 * The pane beside `from` on `side`: of those whose edge meets it there, the one alongside it
 * most, then the one nearest its middle. None at the tab's edge.
 */
export function neighbour(
  laid: readonly (readonly [string, Rect])[],
  from: string,
  side: Side,
): string | null {
  const here = laid.find(([key]) => key === from)?.[1]
  if (here === undefined) return null
  const across = isAcross(side)
  const edge = isForward(side) ? start(here, across) + length(here, across) : start(here, across)
  const meets = (rect: Rect) => {
    const apart = isForward(side)
      ? start(rect, across) - edge
      : edge - (start(rect, across) + length(rect, across))
    return apart >= -0.5 && apart <= PANE_GAP + 0.5
  }
  const middle = (rect: Rect) => start(rect, !across) + length(rect, !across) / 2
  const near = laid
    .filter(([key, rect]) => key !== from && meets(rect) && alongside(here, rect, across) > 0)
    .toSorted(
      ([, a], [, b]) =>
        alongside(here, b, across) - alongside(here, a, across) ||
        Math.abs(middle(a) - middle(here)) - Math.abs(middle(b) - middle(here)),
    )
  return near[0]?.[0] ?? null
}

/** A divider's place: the branch (`path`), the child it stands before, and the share before it. */
export interface DividerAt {
  readonly path: readonly number[]
  readonly at: number
  readonly share: number
}

/**
 * The divider on `side` of pane `key` moved `by` of its branch that way: the nearest branch of
 * that way with a divider on that side (a pane at a branch's end looks further up); at the tab's
 * edge, the divider on its other side, so the arrow's way is always the way a divider goes.
 */
export function dividerStep(tree: PaneTree, key: string, side: Side, by: number): DividerAt | null {
  const path = pathTo(tree, key)
  if (path === null) return null
  const across = isAcross(side)
  const step = isForward(side) ? by : -by
  for (const ahead of [isForward(side), !isForward(side)]) {
    for (let depth = path.length - 1; depth >= 0; depth -= 1) {
      const up = path.slice(0, depth)
      const branch = branchAt(tree, up)
      const place = path[depth] ?? 0
      if (branch === null || branch.across !== across) continue
      const at = ahead ? place + 1 : place
      if (at < 1 || at >= branch.kids.length) continue
      const before = branch.shares.slice(0, at).reduce((sum, one) => sum + one, 0)
      return { path: up, at, share: before + step }
    }
  }
  return null
}
