/**
 * Where a device's picture stands in its tab: as large as the tab holds with its shape kept, never
 * more points across than the device has pixels, in the middle; and how many of the display's pixels
 * that is, which is what the device sends, so nothing is encoded that is not seen.
 */
import type { ScreenShape } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef, useState } from 'react'

import { fittedSize, useSlotRoom } from '../web/page-fit.ts'
import type { PageSize } from '../web/web-pages.ts'
import type { LiveScreen } from './devices-port.ts'

/** The display's pixels in `room`, at most the device's own. */
export function pixelsOf(room: PageSize, shape: PageSize | null, scale: number): PageSize {
  const most = shape ?? { width: Infinity, height: Infinity }
  return {
    width: Math.round(Math.min(room.width * scale, most.width)),
    height: Math.round(Math.min(room.height * scale, most.height)),
  }
}

/** Whether the page can be seen: a window minimised or wholly covered is not. */
function usePageSeen(): boolean {
  const [seen, setSeen] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const look = () => setSeen(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  return seen
}

/** The most a resize is waited out before the device is asked for pictures of another size: each
 *  asks its encoder anew, and a divider dragged passes a hundred sizes. */
const SETTLES_MS = 120

/** Lays `screen`'s canvas in `frame` and shows it at the size `slot` has for it, while it is in
 *  sight; the picture's size in points, null until both are known. */
export function useScreenPlace(
  screen: LiveScreen,
  shape: ScreenShape | null,
  slot: RefObject<HTMLElement | null>,
  frame: RefObject<HTMLElement | null>,
): PageSize | null {
  const seen = usePageSeen()
  const place = useSlotRoom(slot, true)
  // Before the device said its shape, its picture may be as large as the place.
  const room = place === null || shape === null ? place : fittedSize(place, shape)
  const width = room?.width ?? 0
  const height = room?.height ?? 0
  const shown = useRef(false)
  useEffect(() => {
    frame.current?.append(screen.canvas)
    return () => {
      shown.current = false
      screen.hide()
    }
  }, [screen, frame])
  useEffect(() => {
    if (!seen) {
      shown.current = false
      screen.hide()
      return undefined
    }
    if (width === 0 || height === 0) return undefined
    const say = () => {
      const pixels = pixelsOf({ width, height }, shape, devicePixelRatio)
      shown.current = true
      screen.show(pixels.width, pixels.height)
    }
    if (!shown.current) {
      say()
      return undefined
    }
    const settled = setTimeout(say, SETTLES_MS)
    return () => clearTimeout(settled)
  }, [screen, seen, width, height, shape])
  return shape === null ? null : room
}
