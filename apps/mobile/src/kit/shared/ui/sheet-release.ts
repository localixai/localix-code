/**
 * What a sheet's drag toward its edge adds to vaul's: the hand feels the moment letting go would
 * shut it (once each time the drag passes that point, never as it only moves), and a drag that
 * ends in a flick toward the edge shuts it even where vaul, reading the speed over the whole drag,
 * would put it back. The speed is the finger's over its last moments (`fling.ts`).
 */
import { useRef } from 'react'

import { feelKit } from '../lib/feel.ts'
import { FLICK, track, velocity, type Sample } from '../lib/fling.ts'
import type { DrawerEdge } from './drawer-gesture.ts'

interface Dragged {
  readonly pageX: number
  readonly pageY: number
  readonly timeStamp: number
}

/** vaul's `onDrag` and `onRelease` for a sheet from `edge` that shuts past `closeShare`. */
export function useSheetRelease(edge: DrawerEdge, closeShare: number, close: () => void) {
  const drag = useRef<{ past: boolean; samples: Sample[] }>({ past: false, samples: [] })
  const vertical = edge === 'bottom' || edge === 'top'
  // The finger's speed toward the edge is positive.
  const toward = edge === 'bottom' || edge === 'right' ? 1 : -1
  return {
    onDrag: (event: Dragged, share: number): void => {
      const now = drag.current
      const past = share >= closeShare
      if (past && !now.past) feelKit('threshold')
      now.past = past
      now.samples = track(now.samples, {
        at: event.timeStamp,
        x: vertical ? event.pageY : event.pageX,
      })
    },
    onRelease: (event: Dragged, open: boolean): void => {
      // The release is the last sample: a drag turned back before letting go is no flick.
      const samples = track(drag.current.samples, {
        at: event.timeStamp,
        x: vertical ? event.pageY : event.pageX,
      })
      const speed = toward * velocity(samples)
      drag.current = { past: false, samples: [] }
      if (open && speed >= FLICK) close()
    },
  }
}
