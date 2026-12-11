/**
 * A long press on a touch screen, for what a right click does under a mouse (a row's menu): a
 * finger held still for half a second calls `hold`, and the click the lifted finger then makes is
 * swallowed, so the row does not also open. A mouse and a pen are left to their own right click.
 */
import type { MouseEvent, PointerEvent } from 'react'
import { useRef } from 'react'

const HOLD = { ms: 500, px: 10 }

export function useHold(hold: () => void) {
  const start = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const held = useRef(false)
  const stop = () => {
    if (start.current !== null) clearTimeout(start.current.timer)
    start.current = null
  }
  const pointer = {
    onPointerDown: (event: PointerEvent) => {
      held.current = false
      if (event.pointerType !== 'touch') return
      stop()
      const timer = setTimeout(() => {
        start.current = null
        held.current = true
        hold()
      }, HOLD.ms)
      start.current = { x: event.clientX, y: event.clientY, timer }
    },
    onPointerMove: (event: PointerEvent) => {
      const at = start.current
      if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) > HOLD.px) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  }
  return {
    ...pointer,
    /** The four pointer handlers alone, to spread on an element. */
    pointer,
    /** Whether the click now coming is the end of a hold, to be swallowed. */
    held: (event: MouseEvent) => {
      if (!held.current) return false
      held.current = false
      event.preventDefault()
      return true
    },
  }
}
