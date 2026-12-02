/**
 * What the dev page's fake handlers are given and what they return.
 */
import type { HostMessage, Intent, ViewOp, ViewState } from '@localix-code/contracts'

/** What a fake handler can do: send ops or a message, read the state, act later, stop it all. */
export interface FakeContext {
  readonly ops: (list: readonly ViewOp[]) => void
  readonly send: (message: HostMessage) => void
  readonly read: () => ViewState
  readonly later: (ms: number, run: () => void) => void
  readonly stopAll: () => void
}

export type Handlers = {
  readonly [K in Intent['type']]?: (intent: Extract<Intent, { type: K }>) => void
}
