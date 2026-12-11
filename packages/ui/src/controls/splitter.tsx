/**
 * The edge between two parts that the person moves, as the desktop's side edge and the line
 * between its halves: dragged, the part beside it is wider or narrower; the arrow keys move it
 * (Shift a longer step) and Home, or a double click, sets it back. A separator to assistive
 * tools, named for what it sizes, with its width as its value. It is a hairline at rest and a
 * firmer one under the pointer, held or under the keyboard, its width never changing; the
 * place it takes the pointer in is wider than it looks.
 */
import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

import { cn } from '../kit/cn.ts'

export interface SplitterProps {
  /** What it sizes, for assistive tools and its tooltip: `Sidebar width`. */
  readonly label: string
  /** The width of the part it sizes, and the least and most it may be now. */
  readonly value: number
  readonly min: number
  readonly max: number
  /** The part's width when set back. */
  readonly reset: number
  /** Which way dragging widens the part: `right` for a part on its left (the side). */
  readonly grows: 'left' | 'right'
  readonly set: (width: number) => void
  /** Where it stands over the edge, from its parent: `right-0`, `left-0`. */
  readonly className?: string
}

const STEP = 8
const LONG_STEP = 40

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function Splitter(props: SplitterProps) {
  const { value, min, max, grows, set } = props
  const held = useRef<{ readonly x: number; readonly width: number } | null>(null)
  const sign = grows === 'right' ? 1 : -1
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.focus({ preventScroll: true })
    held.current = { x: event.clientX, width: value }
    document.documentElement.classList.add('lx-resizing')
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = held.current
    if (from === null) return
    set(Math.round(clamp(from.width + sign * (event.clientX - from.x), min, max)))
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (held.current === null) return
    held.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    document.documentElement.classList.remove('lx-resizing')
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? LONG_STEP : STEP
    const by = { ArrowRight: step * sign, ArrowLeft: -step * sign }[event.key]
    if (by !== undefined) set(clamp(value + by, min, max))
    else if (event.key === 'Home') set(clamp(props.reset, min, max))
    else return
    event.preventDefault()
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={`${props.label}: drag or use the arrow keys; Home sets it back`}
      className={cn('lx-splitter', props.className)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onDoubleClick={() => set(clamp(props.reset, min, max))}
      onKeyDown={key}
    />
  )
}
