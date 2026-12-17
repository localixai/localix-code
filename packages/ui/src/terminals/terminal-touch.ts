/**
 * Touch gesture handling for a terminal viewport: single-finger scroll drag (rAF-batched with
 * threshold so long-press text selection stays intact), exponential inertial fling, and
 * two-finger pinch-to-zoom for the device's terminal font size.
 */
import type { TerminalKey } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect } from 'react'

import { pressed } from '../controls/terminal-keys.ts'
import type { Sample } from '../lib/fling.ts'
import { track, velocity } from '../lib/fling.ts'
import {
  FLING_MIN_START,
  FLING_STOP,
  flingStep,
  scrollClamped,
  type ScrollBounds,
} from './terminal-scroll-math.ts'

/** The most arrows one drag sends at once on alternate-screen programs. */
const MOST_ARROWS = 10
/** Finger travel (px) before a touch locks into scroll drag, keeping long-press selection intact. */
const DRAG_THRESHOLD = 8

/** Live callbacks read by touch scroll and inertial fling handlers. */
interface TouchPad {
  readonly font: number
  readonly alternate: boolean
  readonly scroll: (rows: number) => void
  readonly type: (keys: readonly TerminalKey[]) => void
  readonly bounds: ScrollBounds | undefined
}

interface DragState {
  startY: number
  y: number
  active: boolean
  samples: Sample[]
}

const spread = (touches: TouchList) => {
  const [one, two] = [touches[0], touches[1]]
  return one && two ? Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY) : 0
}

/** Sends whole rows scrolled by a finger drag (`rows > 0` means finger dragged down = scroll up). */
function emitTouchRows(rows: number, now: TouchPad): boolean {
  if (rows === 0) return true
  if (!now.alternate) {
    const by = -rows
    if (scrollClamped(by, now.bounds)) return false
    now.scroll(by)
    return true
  }
  const arrow = pressed(rows > 0 ? 'ArrowUp' : 'ArrowDown')
  now.type(Array.from({ length: Math.min(MOST_ARROWS, Math.abs(rows)) }, () => arrow))
  return true
}

/** Runs exponential-decay inertial scrolling in rAF; returns a cancel function. */
function startFling(
  initialVelocity: number,
  tall: number,
  latest: RefObject<TouchPad>,
): () => void {
  let raf: number | null = null
  let vel = initialVelocity
  let leftPx = 0
  let prevAt = performance.now()
  const tick = (nowAt: number) => {
    raf = null
    const step = flingStep(vel, nowAt - prevAt, leftPx, latest.current.font * tall)
    prevAt = nowAt
    leftPx = step.left
    vel = step.velocity
    if (step.rows !== 0 && !emitTouchRows(step.rows, latest.current)) return
    if (Math.abs(vel) >= FLING_STOP && !latest.current.alternate) {
      raf = requestAnimationFrame(tick)
    }
  }
  raf = requestAnimationFrame(tick)
  return () => {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
  }
}

/** Advances an active single-finger drag; returns whole rows scrolled (0 if still below threshold). */
function dragRows(drag: DragState, touch: Touch, at: number, row: number): number {
  if (!drag.active) {
    if (Math.abs(touch.clientY - drag.startY) < DRAG_THRESHOLD) return 0
    drag.active = true
  }
  drag.samples = track(drag.samples, { at, x: touch.clientY })
  const rows = Math.trunc((touch.clientY - drag.y) / row)
  drag.y += rows * row
  return rows
}

export interface PadTouchConfig {
  readonly place: RefObject<HTMLElement | null>
  readonly tall: number
  readonly bounds: { readonly least: number; readonly most: number }
  readonly setFont: (font: number) => void
  readonly commitFont: (font: number) => void
  readonly latest: RefObject<TouchPad>
}

/** Handles pinch-to-zoom, rAF-batched touch scroll, and momentum fling on `place`. */
export function usePadTouch(config: PadTouchConfig): void {
  const { place, tall, bounds, setFont, commitFont, latest } = config
  useEffect(() => {
    const element = place.current
    if (element === null) return undefined
    let drag: DragState | null = null
    let pinch: { spread: number; font: number } | null = null
    let pendingRows = 0
    let flushRaf: number | null = null
    let stopFling: (() => void) | null = null
    const cancelFling = () => {
      stopFling?.()
      stopFling = null
    }
    const flushDrag = () => {
      flushRaf = null
      const rows = pendingRows
      pendingRows = 0
      if (rows !== 0) emitTouchRows(rows, latest.current)
    }
    const start = (event: TouchEvent) => {
      cancelFling()
      if (event.touches.length === 2) {
        pinch = { spread: spread(event.touches), font: latest.current.font }
        drag = null
      } else if (event.touches.length === 1 && event.touches[0]) {
        const y = event.touches[0].clientY
        drag = { startY: y, y, active: false, samples: [{ at: event.timeStamp, x: y }] }
      }
    }
    const move = (event: TouchEvent) => {
      if (pinch !== null && event.touches.length === 2 && pinch.spread > 0) {
        event.preventDefault()
        const next = Math.round(pinch.font * (spread(event.touches) / pinch.spread))
        setFont(Math.min(bounds.most, Math.max(bounds.least, next)))
        return
      }
      const touch = event.touches[0]
      if (drag === null || touch === undefined) return
      const rows = dragRows(drag, touch, event.timeStamp, latest.current.font * tall)
      if (drag.active) event.preventDefault()
      if (rows === 0) return
      pendingRows += rows
      if (flushRaf === null) flushRaf = requestAnimationFrame(flushDrag)
    }
    const end = () => {
      if (pinch !== null) commitFont(latest.current.font)
      if (drag?.active && !latest.current.alternate) {
        const vel = velocity(drag.samples)
        if (Math.abs(vel) >= FLING_MIN_START) stopFling = startFling(vel, tall, latest)
      }
      pinch = null
      drag = null
    }
    element.addEventListener('touchstart', start, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end)
    element.addEventListener('touchcancel', end)
    return () => {
      cancelFling()
      if (flushRaf !== null) cancelAnimationFrame(flushRaf)
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
    }
  }, [place, tall, bounds, setFont, commitFont, latest])
}
