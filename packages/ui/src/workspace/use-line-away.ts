/**
 * Whether a phone's top line stands aside: reading on down a chat puts it away, a move back up
 * brings it, and it is always there near the chat's top. Only the person's own moves count: a chat
 * whose content changed under the scroll (an answer coming in, older turns read) moves nothing.
 */
import { useEffect, useRef, useState } from 'react'

/** Where a scroller stands: how far down, and how tall what it holds is. */
export interface Stand {
  readonly top: number
  readonly height: number
}

/** The line's state: where the scroller was last seen, how far it went one way, and the answer. */
export interface LineState extends Stand {
  readonly run: number
  readonly away: boolean
}

/** How far a move goes before the line answers it, and how near the top it always stands. */
const RUN = 24
const NEAR_TOP = 96

export const lineAt = ({ top, height }: Stand): LineState => ({ top, height, run: 0, away: false })

/** The line after the scroller came to `now`. */
export function lineAfter(was: LineState, now: Stand): LineState {
  if (now.top <= NEAR_TOP) return lineAt(now)
  if (now.height !== was.height) return { ...was, ...now, run: 0 }
  const step = now.top - was.top
  const run = Math.sign(step) === Math.sign(was.run) ? was.run + step : step
  const away = Math.abs(run) < RUN ? was.away : run > 0
  return { ...now, run, away }
}

/** Follows the chat's scroller on screen while `on`; off, the line stands. `show` brings it back
 *  at once (the keyboard came to one of its buttons). */
export function useLineAway(on: boolean): { readonly away: boolean; readonly show: () => void } {
  const [away, setAway] = useState(false)
  const seen = useRef<{ readonly node: Element; readonly state: LineState } | null>(null)
  useEffect(() => {
    seen.current = null
    setAway(false)
    if (!on) return undefined
    const heard = (event: Event) => {
      const node = event.target
      if (!(node instanceof Element) || !node.classList.contains('lx-scroller')) return
      const now = { top: node.scrollTop, height: node.scrollHeight }
      const was = seen.current
      const state = was?.node === node ? lineAfter(was.state, now) : lineAt(now)
      seen.current = { node, state }
      setAway(state.away)
    }
    // A scroll does not bubble: it is heard on its way down.
    document.addEventListener('scroll', heard, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', heard, { capture: true })
  }, [on])
  return { away: on && away, show: () => setAway(false) }
}
