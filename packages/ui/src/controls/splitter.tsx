/**
 * The edge between two parts that the person moves (the side's edge, the line between two halves):
 * dragged, the part beside it is wider or narrower; the arrow keys move it (Shift a longer step)
 * and Home, or a double click, sets it back. A separator to assistive tools, named for what it
 * sizes, with its width as its value. It is a hairline at rest and a firmer one under the pointer,
 * held or under the keyboard, its width never changing; the place it takes the pointer in is wider
 * than it looks. Between two panes one above the other it lies across (`along="y"`) and moves up
 * and down. A part that may be put away (the side) goes when the edge is pulled well past its least
 * width (`away`) and, in the same hold, comes back as the pointer does (`edge-hold.ts`): the hold
 * is the page's, so it outlives the edge. A drag gives the keyboard back to what had it, so the edge
 * is not left lit and what was being typed goes on; a press alone leaves it here for the arrows.
 */
import { useEffect, useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

import { cn } from '../kit/cn.ts'
import type { Grows } from './edge-hold.ts'
import { GROWS, holdEdge } from './edge-hold.ts'

export interface SplitterProps {
  /** What it sizes, for assistive tools and its tooltip: `Sidebar width`. */
  readonly label: string
  /** The width of the part it sizes, and the least and most it may be now. */
  readonly value: number
  readonly min: number
  readonly max: number
  /** The part's width when set back. */
  readonly reset: number
  /** Which way dragging widens the part: `right` for a part on its left (the side), `down` for
   *  a part above it. */
  readonly grows: Grows
  readonly set: (width: number) => void
  /** What Home and a double click do instead of setting `reset` (a split made even). */
  readonly onReset?: () => void
  /** Told once as the person lets go, with the size it was let go at. */
  readonly done?: (width: number) => void
  /** Where it stands over the edge, from its parent: `right-0`, `left-0`. */
  readonly className?: string
  /** Puts the part away (`true`) and back (`false`) while it is held (the side's hide). */
  readonly away?: (away: boolean) => void
}

const STEP = 8
const LONG_STEP = 40

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** How far an arrow key moves the edge that grows `grows`; none for another key. */
function arrowStep(event: KeyboardEvent, grows: SplitterProps['grows']): number | undefined {
  const { sign, y } = GROWS[grows]
  const step = (event.shiftKey ? LONG_STEP : STEP) * sign
  const arrows: Readonly<Record<string, number>> = y
    ? { ArrowDown: step, ArrowUp: -step }
    : { ArrowRight: step, ArrowLeft: -step }
  return arrows[event.key]
}

/** Gives the keyboard, taken for a hold by `edge`, back to what had it. */
function giveBack(edge: HTMLElement, before: Element | null): void {
  if (document.activeElement !== edge) return
  edge.blur()
  if (before instanceof HTMLElement && before !== edge) before.focus({ preventScroll: true })
}

export function Splitter(props: SplitterProps) {
  const { value, min, max, grows, set } = props
  const { y } = GROWS[grows]
  const ends = useRef<(() => void) | null>(null)
  const mayGo = props.away !== undefined
  // Taken away while held (its split undone), the edge lets go, so no terminal waits for it; the
  // edge of a part that may go is taken away as it goes, and the hold goes on to bring it back.
  useEffect(
    () => () => {
      if (!mayGo) ends.current?.()
    },
    [mayGo],
  )
  const reset = () => (props.onReset ? props.onReset() : set(clamp(props.reset, min, max)))
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const edge = event.currentTarget
    const before = document.activeElement
    edge.focus({ preventScroll: true })
    const done = (width: number) => {
      if (width !== value) giveBack(edge, before)
      props.done?.(width)
    }
    const at = y ? event.clientY : event.clientX
    const away = props.away === undefined ? undefined : { put: props.away, now: false }
    ends.current = holdEdge({ at, width: value, min, max, grows, set, done }, away)
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = arrowStep(event, grows)
    if (by !== undefined) {
      set(clamp(value + by, min, max))
      props.done?.(clamp(value + by, min, max))
    } else if (event.key === 'Home') reset()
    else return
    event.preventDefault()
  }
  return (
    <div
      role="separator"
      aria-orientation={y ? 'horizontal' : 'vertical'}
      data-along={y ? 'y' : undefined}
      aria-label={props.label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={`${props.label}: drag or use the arrow keys; Home sets it back`}
      className={cn('lx-splitter', props.className)}
      onPointerDown={down}
      onDoubleClick={reset}
      onKeyDown={key}
    />
  )
}
