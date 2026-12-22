/**
 * What came from outside the window (an answer on a notice, a file shared from another app) held
 * until the page can do it: the phone may have slept or only just opened, and its link comes back
 * a moment later. Each change of the page is a try; past a bounded wait the caller says what did
 * not go, so nothing is lost in silence.
 */
import type { ViewState } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'

/** Runs `run` once the wait is over, unless the returned call stops it. */
export type Later = (run: () => void) => () => void

/** How long a thing waits for the link: a sleeping phone's comes back within it. */
const WAIT_MS = 30_000

export const afterWait: Later = (run) => {
  const timer = setTimeout(run, WAIT_MS)
  return () => clearTimeout(timer)
}

/** Whether the computer answers now. */
export const linked = ({ connection }: ViewState): boolean =>
  connection.phase === 'ready' && connection.recovering !== true

/** Tries `act` now and at each change of the page until it is done; `late` when it never is. */
export function until(
  store: PageStore,
  act: () => boolean,
  late: () => void,
  later: Later = afterWait,
): void {
  if (act()) return
  const end = () => {
    stopStore()
    stopWait()
  }
  const stopStore = store.subscribe(() => {
    if (act()) end()
  })
  const stopWait = later(() => {
    end()
    late()
  })
}
