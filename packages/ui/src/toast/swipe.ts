/**
 * A toast a finger throws away, and where it docks by viewport. On phones and compact touch
 * screens it docks at the top centre so it clears bottom sheets, the composer and the keyboard,
 * tracking drags sideways or up; elsewhere it docks in the top corner, under the bell, and tracks
 * the same. Past 64px or on a quick flick the toast is dismissed; otherwise it settles
 * back (at once under reduced motion), as it does where the page takes the finger for a scroll of
 * its longer words. A mouse keeps the close button and the timer; only a touch or a pen drags.
 */
import type { PointerEvent } from 'react'
import { useRef } from 'react'

import { useCompactTouch, usePhone } from '../lib/screen.ts'

/** Where the toaster docks on the viewport. */
export type ToastPlace = 'top' | 'corner'

/** How far, or how fast, a finger throws a toast away. */
const DISMISS_PX = 64
const FLICK_PX_PER_MS = 0.5
const SETTLE = 'transform 200ms var(--lx-ease-soft), opacity 200ms var(--lx-ease-soft)'

interface Start {
  readonly x: number
  readonly y: number
  readonly at: number
}

/** The offset a drag gives the toast: sideways either way, or up, toward the edge it is docked to. */
function offsetOf(start: Start, event: PointerEvent<HTMLElement>): { x: number; y: number } {
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx, y: 0 }
  return { x: 0, y: Math.min(0, dy) }
}

function paint(element: HTMLElement, offset: { x: number; y: number }, transition: string): void {
  const travelled = Math.hypot(offset.x, offset.y)
  element.style.transition = transition
  element.style.transform = `translate3d(${offset.x}px, ${offset.y}px, 0)`
  element.style.opacity = `${Math.max(0.2, 1 - travelled / (DISMISS_PX * 3))}`
}

export function useToastSwipe(onDismiss: () => void, still: boolean) {
  const start = useRef<Start | null>(null)
  const settle = (event: PointerEvent<HTMLElement>): void => {
    if (start.current === null) return
    start.current = null
    paint(event.currentTarget, { x: 0, y: 0 }, still ? 'none' : SETTLE)
  }
  const end = (event: PointerEvent<HTMLElement>): void => {
    const from = start.current
    if (!from) return
    const offset = offsetOf(from, event)
    const travelled = Math.hypot(offset.x, offset.y)
    const speed = travelled / Math.max(1, performance.now() - from.at)
    const isThrown = travelled > DISMISS_PX || (travelled > 16 && speed > FLICK_PX_PER_MS)
    if (!isThrown) return settle(event)
    start.current = null
    onDismiss()
  }
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' || !event.isPrimary) return
      if (event.target instanceof Element && event.target.closest('button')) return
      event.currentTarget.setPointerCapture?.(event.pointerId)
      start.current = { x: event.clientX, y: event.clientY, at: performance.now() }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (start.current) paint(event.currentTarget, offsetOf(start.current, event), 'none')
    },
    onPointerUp: end,
    onPointerCancel: settle,
  }
}

/** Where the toast docks: top centre on phones and compact touch screens, the top corner else. */
export function useToastPlace(): ToastPlace {
  const phone = usePhone()
  const compactTouch = useCompactTouch()
  return phone || compactTouch ? 'top' : 'corner'
}
