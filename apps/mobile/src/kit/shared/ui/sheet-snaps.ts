/**
 * A sheet's stops from the bottom: its lowest height, the whole screen above it, and how a
 * finger moves it between the two (`MobileDrawer`'s `snapPoints`).
 */
import { useEffect, useRef, useState } from 'react'

import { feelKit } from '../lib/feel.ts'

/**
 * A sheet's stops, as a phone's own half sheets have them: it opens at the lowest height (a share
 * of the screen), a swipe up lets it rise to the whole screen, a swipe down from there brings it
 * back to the lowest, and a longer one, or one from the lowest, shuts it. The height is the
 * sheet's own (`data-stops` eases it, `phone.css`); vaul's snap points are not used, since vaul,
 * let go below its lowest point, springs back up to it before the sheet can shut, and moves the
 * sheet to its point whenever the list of points changes. While a higher stop is left the sheet
 * carries `data-can-rise`, so a swipe up on its list raises it before the list scrolls
 * (`drawer-gesture.ts`).
 */
export function useSnaps(points: readonly number[] | undefined, open: boolean) {
  const [full, setFull] = useState(false)
  const start = useRef<number | null>(null)
  const risen = useRef(false)
  useEffect(() => {
    if (open) setFull(false)
  }, [open])
  if (!points || points.length === 0) return { root: {}, content: {}, height: undefined }
  const lowest = points[0] ?? 1
  const height = full ? '100dvh' : `${lowest * 100}dvh`
  // The height React gave the sheet, put back once a finger's rise lets go of it.
  const settle = (sheet: HTMLElement): void => {
    sheet.style.height = height
  }
  return {
    root: {},
    // The finger's way is read on the sheet itself: vaul, let go after a drag up, tells nothing.
    // A drag down far enough shuts the sheet in vaul whatever height it has.
    content: {
      'data-stops': '',
      ...(full ? {} : { 'data-can-rise': '' }),
      onPointerDown: (event: { readonly clientY: number }) => {
        start.current = event.clientY
        risen.current = false
      },
      // A half sheet follows the finger up as it rises, to the screen's top at most, so it is
      // the sheet that moves under the finger and not its list or the page behind.
      onPointerMove: (event: { readonly clientY: number; readonly currentTarget: HTMLElement }) => {
        const from = start.current
        if (from === null || full) return
        const up = Math.max(0, from - event.clientY)
        event.currentTarget.style.height = `min(100dvh, calc(${lowest * 100}dvh + ${up}px))`
        const past = up > RISE_PX
        if (past && !risen.current) feelKit('threshold')
        risen.current = past
      },
      onPointerCancel: (event: { readonly currentTarget: HTMLElement }) => {
        start.current = null
        settle(event.currentTarget)
      },
      onPointerUp: (event: { readonly clientY: number; readonly currentTarget: HTMLElement }) => {
        const from = start.current
        start.current = null
        settle(event.currentTarget)
        if (from === null) return
        const moved = event.clientY - from
        // The hand felt the rise as it passed its point; the way down is vaul's drag, felt there.
        if (!full && moved < -RISE_PX) setFull(true)
        else if (full && moved > RISE_PX) setFull(false)
      },
    },
    height,
  }
}

/** How far a finger moves a half sheet up, or a whole one down, to go to the other stop. */
const RISE_PX = 48
