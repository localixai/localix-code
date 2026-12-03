/**
 * What a dev story is: a starting state, a route, ops on a timeline, and drafts to start with.
 */
import type { Route, Screen, ViewOp, ViewState } from '@localix-code/contracts'
import type { Draft } from '@localix-code/ui'

export interface Beat {
  readonly at: number
  readonly ops: readonly ViewOp[]
}

export interface Story {
  readonly state: ViewState
  readonly route: Route
  readonly beats: readonly Beat[]
  /** Composer drafts to start with, by session. */
  readonly drafts?: Readonly<Record<string, Draft>>
  /** A screen the host shows over the route, as its History action does. */
  readonly screen?: Screen
  /** Keys pressed once it is up, as the page's `keys=` query presses them. */
  readonly keys?: readonly string[]
}
