/**
 * A drag carried out of a layer that covers the page (the phone's drawer over the chat): held at
 * the screen's right edge for a moment, the layer steps away and the drag goes on over what it
 * covered, so a file of the drawer's tree can be dropped into the chat. Read from the drag's own
 * `dragover`, so a finger's drag (`touch-drag.ts`) and a mouse's step it away alike.
 */
import { useEffect, useRef } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { dragUnderWay } from './payload.ts'

/** The strip at the right edge a drag rests in to step the layer away. */
export const AWAY_PX = 48
/** How long it rests there first: as long as a folder takes to open under a drag. */
export const AWAY_MS = 600

/** Whether a drag at `x` on a page `width` wide is in the strip. */
export const atAwayEdge = (x: number, width: number): boolean => x >= width - AWAY_PX

/** While `open`, steps the layer `away` when a drag of the page's rests at the right edge. */
export function useDragAway(open: boolean, away: () => void): void {
  const latest = useRef(away)
  latest.current = away
  useEffect(() => {
    if (!open) return undefined
    let timer: ReturnType<typeof setTimeout> | null = null
    const stop = (): void => {
      if (timer !== null) clearTimeout(timer)
      timer = null
    }
    const over = (event: DragEvent): void => {
      if (dragUnderWay() === null || !atAwayEdge(event.clientX, innerWidth)) return stop()
      timer ??= setTimeout(() => {
        timer = null
        feelTouch('threshold')
        latest.current()
      }, AWAY_MS)
    }
    document.addEventListener('dragover', over, { passive: true })
    document.addEventListener('dragend', stop, { passive: true })
    document.addEventListener('drop', stop, { passive: true })
    return () => {
      stop()
      document.removeEventListener('dragover', over)
      document.removeEventListener('dragend', stop)
      document.removeEventListener('drop', stop)
    }
  }, [open])
}
