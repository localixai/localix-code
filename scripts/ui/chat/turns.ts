//! The end of a turn the chat sent. In ACP v2 `session/prompt` answers once the message is in the
//! session (its `messageId`); the turn ends with the session's `idle` state, which says why it
//! stopped (`stopReason`, with the error when it failed) and what it used. The wait is armed before
//! the prompt goes, and an idle state counts once the session said it ran after that, or when it
//! names a reason: a state that only lists background work that ended is no end of a turn.
import type { Error as AcpError, KnownStateUpdate, Usage } from '@localix-ai/localixd-sdk'

/** How a turn ended. */
export interface TurnEnd {
  readonly stopReason: string | null
  readonly usage: Usage | null
  /** What went wrong, when it stopped with `error`. */
  readonly error: AcpError | null
}

interface Waiting {
  readonly session: string
  running: boolean
  readonly resolve: (end: TurnEnd) => void
  readonly reject: (reason: unknown) => void
}

export function createTurns() {
  let waiting: Waiting | null = null
  return {
    /** Waits for the turn of `session` the chat is about to send to end. */
    arm(session: string): Promise<TurnEnd> {
      waiting?.reject(new Error('another turn began'))
      return new Promise((resolve, reject) => {
        waiting = { session, running: false, resolve, reject }
      })
    },
    /** A state of `session`; true when it ended the turn waited for. */
    heard(session: string, state: KnownStateUpdate): boolean {
      const turn = waiting
      if (!turn || turn.session !== session) return false
      if (state.state !== 'idle') {
        turn.running = true
        return false
      }
      const stopReason = state.stopReason ?? null
      if (!turn.running && stopReason === null) return false
      waiting = null
      const error = 'error' in state && state.error ? (state.error as AcpError) : null
      turn.resolve({ stopReason, usage: state.usage ?? null, error })
      return true
    },
    /** The turn will not end here (the link ended): its wait fails with `reason`. */
    drop(reason: unknown) {
      waiting?.reject(reason)
      waiting = null
    },
  }
}
