/**
 * A window's page followed through a load (TERM-136), by the state the platform tells of it, never
 * asked on a period: something that may move the page is done, a load that begins within a short
 * while (the page loading, or a new load committed) is followed until it ends, and the state it
 * ended in is the answer; still loading at the bound, there is none. A load ends when it stopped
 * with a load committed since the ask (a new epoch) or failed: a new view's first word (its blank,
 * no load committed) and a stop before the commit are not its end. A page that was loading
 * already is followed until its load ends so. The person's stop ends a follow at once, with why.
 */
import type { PageState, WebPages } from '@localix-code/ui'

/** How long a load is given to begin, and to end, and what ends the follow before. */
export interface LoadBounds {
  readonly beginMs?: number
  readonly endMs?: number
  readonly stop?: AbortSignal
}

/** What stops a follow not begun yet. */
const unfollowed = (): void => undefined

/** `start` done on page `id`, then its load followed: the state it ended in, or null when the page
 *  is still loading at the bound (or is no page). */
export function followLoad(
  pages: WebPages,
  id: string,
  start: () => void,
  { beginMs = 2000, endMs = 15_000, stop: stopped }: LoadBounds = {},
): Promise<PageState | null> {
  return new Promise((done, fail) => {
    stopped?.throwIfAborted()
    let first: PageState | null = null
    let last: PageState | null = null
    let begun = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let stop: () => void = unfollowed
    let ended = false
    const finish = (tell: () => void) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      stop()
      stopped?.removeEventListener('abort', abandon)
      tell()
    }
    const end = (state: PageState | null) => finish(() => done(state))
    const abandon = () => finish(() => fail(stopped?.reason))
    stopped?.addEventListener('abort', abandon)
    const begin = () => {
      begun = true
      clearTimeout(timer)
      timer = setTimeout(() => end(null), endMs)
    }
    const heard = (state: PageState) => {
      last = state
      if (first === null) {
        first = state
        if (state.loading) begin()
        return
      }
      if (!begun && (state.loading || state.epoch !== first.epoch)) begin()
      const committed = state.epoch !== first.epoch || state.failed !== null
      if (begun && !state.loading && committed) end(state)
    }
    stop = pages.follow(id, heard)
    if (ended) return
    if (first === null) {
      end(null)
      return
    }
    if (!begun) timer = setTimeout(() => end(last), beginMs)
    start()
  })
}
