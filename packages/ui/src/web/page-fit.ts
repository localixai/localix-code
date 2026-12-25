/**
 * A page at a size of its own (a phone's), fitted in its slot (TERM-136): drawn at that size when
 * the slot holds it, else scaled down by the lesser of the two scales, never up, as the Mac's shell
 * fits the native page in the frame it is given (`geometry.rs`), so the frame and the page are
 * one rectangle. The size is worked out from the slot as measured, not left to container units,
 * which a web view may resolve against the window instead of the slot and so draw the frame wider
 * than the page.
 */
import type { RefObject } from 'react'
import { useEffect, useState } from 'react'

import type { PageSize } from './web-pages.ts'

/** `size` scaled down to fit `room`, keeping its proportions. */
export function fittedSize(room: PageSize, size: PageSize): PageSize {
  const scale = Math.max(0, Math.min(1, room.width / size.width, room.height / size.height))
  return { width: size.width * scale, height: size.height * scale }
}

/** The content box of `slot` in points, as it resizes; null until it is measured or while not `on`. */
export function useSlotRoom(slot: RefObject<HTMLElement | null>, on: boolean): PageSize | null {
  const [room, setRoom] = useState<PageSize | null>(null)
  useEffect(() => {
    const node = slot.current
    if (!on || node === null) return undefined
    const watch = new ResizeObserver(([entry]) => {
      if (entry === undefined) return
      const { width, height } = entry.contentRect
      setRoom((was) => (was?.width === width && was.height === height ? was : { width, height }))
    })
    watch.observe(node)
    return () => watch.disconnect()
  }, [slot, on])
  return room
}

/** The frame's size in `slot` for `size`; null with no size. */
export function useFittedFrame(
  slot: RefObject<HTMLElement | null>,
  size: PageSize | null,
): PageSize | null {
  const room = useSlotRoom(slot, size !== null)
  return size === null || room === null ? null : fittedSize(room, size)
}
