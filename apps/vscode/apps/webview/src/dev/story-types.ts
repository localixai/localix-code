/**
 * What a dev story is: a starting state, a route, ops on a timeline, and drafts to start with.
 */
import type { Route, ViewOp, ViewState } from '@localix-acp/contracts'
import type { Draft } from '@localix-acp/ui'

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
}
