/**
 * A toast a finger throws away, and where it docks by viewport. On phones and compact touch
 * screens it docks at the top centre so it clears bottom sheets, the composer and the keyboard,
 * tracking drags sideways or up; on desktop it docks at the bottom centre and tracks drags
 * sideways or down. Past 64px or on a quick flick the toast is dismissed; otherwise it settles
 * back (at once under reduced motion). A mouse keeps the close button and the timer; only a touch
 * or a pen drags.
 */
import type { PointerEvent } from 'react'
import { useRef, useSyncExternalStore } from 'react'

import { matches, usePhone } from '../lib/screen.ts'

/** Where the toaster docks on the viewport. */
export type ToastPlace = 'top' | 'bottom'

/** Compact touch devices (phones, unfolded foldables, small tablets) dock toasts at the top. */
const COMPACT_TOUCH_QUERY = '(pointer: coarse) and (max-width: 63.99rem)'

/** How far, or how fast, a finger throws a toast away. */
const DISMISS_PX = 64
const FLICK_PX_PER_MS = 0.5
const SETTLE = 'transform 200ms var(--lx-ease-soft), opacity 200ms var(--lx-ease-soft)'

interface Start {
  readonly x: number
  readonly y: number
  readonly at: number
}

/** The offset a drag gives the toast: sideways either way, or toward the edge it is docked to. */
function offsetOf(
  start: Start,
  event: PointerEvent<HTMLElement>,
  place: ToastPlace,
): { x: number; y: number } {
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  if (Math.abs(dx) >= Math.abs(dy)) return { x: dx, y: 0 }
  return { x: 0, y: place === 'top' ? Math.min(0, dy) : Math.max(0, dy) }
}

function paint(element: HTMLElement, offset: { x: number; y: number }, transition: string): void {
  const travelled = Math.hypot(offset.x, offset.y)
  element.style.transition = transition
  element.style.transform = `translate3d(${offset.x}px, ${offset.y}px, 0)`
  element.style.opacity = `${Math.max(0.2, 1 - travelled / (DISMISS_PX * 3))}`
}

export function useToastSwipe(onDismiss: () => void, still: boolean, place: ToastPlace = 'bottom') {
  const start = useRef<Start | null>(null)
  const end = (event: PointerEvent<HTMLElement>): void => {
    const from = start.current
    start.current = null
    if (!from) return
    const offset = offsetOf(from, event, place)
    const travelled = Math.hypot(offset.x, offset.y)
    const speed = travelled / Math.max(1, performance.now() - from.at)
    if (travelled > DISMISS_PX || (travelled > 16 && speed > FLICK_PX_PER_MS)) return onDismiss()
    paint(event.currentTarget, { x: 0, y: 0 }, still ? 'none' : SETTLE)
  }
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' || !event.isPrimary) return
      if (event.target instanceof Element && event.target.closest('button')) return
      event.currentTarget.setPointerCapture?.(event.pointerId)
      start.current = { x: event.clientX, y: event.clientY, at: performance.now() }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (start.current) paint(event.currentTarget, offsetOf(start.current, event, place), 'none')
    },
    onPointerUp: end,
    onPointerCancel: end,
  }
}

function useCompactTouch(): boolean {
  return useSyncExternalStore(
    (changed) => {
      if (typeof matchMedia !== 'function') return () => undefined
      const list = matchMedia(COMPACT_TOUCH_QUERY)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => matches(COMPACT_TOUCH_QUERY),
    () => false,
  )
}

/** Where the toast docks: top centre on phones and compact touch screens, bottom centre else. */
export function useToastPlace(): ToastPlace {
  const phone = usePhone()
  const compactTouch = useCompactTouch()
  return phone || compactTouch ? 'top' : 'bottom'
}
