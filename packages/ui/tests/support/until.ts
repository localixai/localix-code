/**
 * Waiting in a test for what the ui does after an await of its own (a file read, a host's
 * answer): until the condition holds, a turn of the event loop at a time inside React's `act`,
 * never for a number of milliseconds. A fixed sleep passes on a quiet machine and fails on a
 * loaded runner; this passes as soon as the thing happened and fails, saying so, only when it
 * never does.
 */
import { act } from 'react'

/** The longest a test waits for one thing, in ms: far past any honest answer. */
const MOST_MS = 5000

export async function until(ready: () => boolean, what = 'the condition'): Promise<void> {
  const end = Date.now() + MOST_MS
  while (!ready()) {
    if (Date.now() > end) throw new Error(`until: ${what} never came`)
    await act(async () => new Promise<void>((turn) => setTimeout(turn, 0)))
  }
}
