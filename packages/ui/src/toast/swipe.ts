/**
 * A toast a finger throws away, and where it stands on a phone. It follows a drag sideways or
 * down, and past 64px or on a quick flick it is dismissed; otherwise it settles back (at once
 * under reduced motion). A mouse keeps the close button and the timer; only a touch or a pen
 * drags. On a phone it stands 8px above the composer (`.lx-composer`), read as each toast shows
 * and again whenever the composer changes size, so it never covers Send.
 */
import type { CSSProperties, PointerEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { usePhone } from '../lib/screen.ts'

/** How far, or how fast, a finger throws a toast away. */
const DISMISS_PX = 64
const FLICK_PX_PER_MS = 0.5
const SETTLE = 'transform 200ms var(--lx-ease-soft), opacity 200ms var(--lx-ease-soft)'

interface Start {
  readonly x: number
  readonly y: number
  readonly at: number
}

/** The offset a drag gives the toast: sideways either way, or down; never up into the page. */
function offsetOf(start: Start, event: PointerEvent<HTMLElement>): { x: number; y: number } {
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  return Math.abs(dx) >= Math.abs(dy) ? { x: dx, y: 0 } : { x: 0, y: Math.max(0, dy) }
}

function paint(element: HTMLElement, offset: { x: number; y: number }, transition: string): void {
  const travelled = Math.hypot(offset.x, offset.y)
  element.style.transition = transition
  element.style.transform = `translate3d(${offset.x}px, ${offset.y}px, 0)`
  element.style.opacity = `${Math.max(0.2, 1 - travelled / (DISMISS_PX * 3))}`
}

export function useToastSwipe(onDismiss: () => void, still: boolean) {
  const start = useRef<Start | null>(null)
  const end = (event: PointerEvent<HTMLElement>): void => {
    const from = start.current
    start.current = null
    if (!from) return
    const offset = offsetOf(from, event)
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
      if (start.current) paint(event.currentTarget, offsetOf(start.current, event), 'none')
    },
    onPointerUp: end,
    onPointerCancel: end,
  }
}

/** How high the composer's top stands above the screen's bottom, while toast `id` shows. */
function useComposerClearance(id: number | undefined): number | undefined {
  const [clearance, setClearance] = useState<{ readonly id: number; readonly px: number }>()
  useEffect(() => {
    const composer = id === undefined ? null : document.querySelector<HTMLElement>('.lx-composer')
    if (id === undefined || !composer) return undefined
    // An observed element reports its size once at once, so this is also the first reading.
    const observer = new ResizeObserver(() => {
      const top = composer.getBoundingClientRect().top
      setClearance({ id, px: Math.max(0, window.innerHeight - top) })
    })
    observer.observe(composer)
    return () => observer.disconnect()
  }, [id])
  return clearance !== undefined && clearance.id === id ? clearance.px : undefined
}

/** Where the toast stands: 8px above the composer on a phone, else its own bottom. */
export function useToastPlace(id: number | undefined): CSSProperties | undefined {
  const clearance = useComposerClearance(usePhone() ? id : undefined)
  return clearance === undefined ? undefined : { bottom: `${clearance + 8}px` }
}
