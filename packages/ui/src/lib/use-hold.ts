/**
 * A long press on a touch screen, for what a right click does under a mouse (a row's actions),
 * and the start of a finger's drag: the one long press of every row (a session, an entry of the
 * Files tree, a change in Git). Its path is `hold.ts`'s: held still for half a second, the row is
 * felt (`threshold`), lifts (`data-held`) and its actions open (`hold`, the row's sheet) with the
 * finger still down; moved on, a row that drags shuts them and is dragged under the finger
 * through the page's one drag (`drag/touch-drag.ts`). The click the lifted finger then makes is
 * swallowed, so the row does not also open, and the system's own long press (its context menu, its text selection) never comes. From
 * the hold the page keeps the finger from scrolling, so the drag is the row's and not the list's.
 * A mouse and a pen are left to their own right click and drag.
 */
import type { MouseEvent, PointerEvent } from 'react'
import { useEffect, useRef } from 'react'

import { setFingerPressing, startTouchDrag, type TouchDrag } from '../drag/touch-drag.ts'
import { shutTopSurface } from '../controls/dialog-hooks.ts'
import { feelTouch } from './feel.ts'
import type { HoldAct, Press, Spot, Stepped } from './hold.ts'
import { cancelled, held, HOLD_MS, keepsFinger, lifted, moved, pressAt } from './hold.ts'

const OVER: Press = { phase: 'over', start: { x: 0, y: 0 } }

/** Whether the press began on something that drags (`useDragSource`). */
const drags = (from: Element | null): boolean =>
  (from?.closest('[draggable="true"]') ?? null) !== null

/**
 * The finger's moves past the hold are kept from the browser, which would scroll the list under
 * the row: one listener for the document, not passive, since it must say no; it reads only a
 * flag. It is added at the first touch of a row, not with the page: a page never
 * touched keeps every scroll free of it.
 */
let keeping = false
let listening = false

/** Whether a held row has the finger now: its moves are its own (the drawer's pull leaves them). */
export const holdKeepsFinger = (): boolean => keeping
function keepFinger(event: TouchEvent): void {
  if (keeping && event.cancelable) event.preventDefault()
}
function listenForFinger(): void {
  if (listening) return
  listening = true
  document.addEventListener('touchmove', keepFinger, { passive: false })
}

/**
 * The click the browser makes as the finger of a long press lifts: it lands on whatever is under
 * the finger then (the sheet that rose as it lifted, its veil), so it is taken before anything
 * hears it. A lift that makes no click leaves the next real click alone.
 */
function swallowNextClick(): void {
  const take = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    removeEventListener('click', take, true)
  }
  addEventListener('click', take, true)
  setTimeout(() => removeEventListener('click', take, true), HOLD_MS)
}

const spot = (event: PointerEvent): Spot => ({ x: event.clientX, y: event.clientY })

interface Live {
  press: Press
  from: Element | null
  row: HTMLElement | null
  timer: ReturnType<typeof setTimeout> | null
  drag: TouchDrag | null
  /** The lifted finger's click is the end of a hold, to be swallowed. */
  swallow: boolean
}

/** `hold` opens the row's actions; it is told the element the finger held. */
export function useHold(hold: (from: Element) => void) {
  const live = useRef<Live>({
    press: OVER,
    from: null,
    row: null,
    timer: null,
    drag: null,
    swallow: false,
  })
  const latest = useRef(hold)
  latest.current = hold
  const act = (step: Stepped, at: Spot): void => {
    const now = live.current
    now.press = step.press
    keeping = keepsFinger(step.press)
    setFingerPressing(step.press.phase !== 'over')
    ACTS[step.act](now, at, latest.current)
    if (!keepsFinger(step.press)) now.row?.removeAttribute('data-held')
  }
  useEffect(
    () => () => {
      const now = live.current
      if (now.timer !== null) clearTimeout(now.timer)
      now.drag?.cancel()
      keeping = false
      setFingerPressing(false)
    },
    [],
  )
  const pointer = {
    onPointerDown: (event: PointerEvent) => {
      const now = live.current
      now.swallow = false
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      listenForFinger()
      if (now.timer !== null) clearTimeout(now.timer)
      const from = event.target instanceof Element ? event.target : null
      now.from = from
      // The row that lifts: the one that drags, else the element the handlers are on.
      const row = from?.closest<HTMLElement>('[draggable="true"]') ?? event.currentTarget
      now.row = row instanceof HTMLElement ? row : null
      now.press = pressAt(spot(event))
      setFingerPressing(true)
      const at = spot(event)
      now.timer = setTimeout(() => {
        now.timer = null
        act(held(now.press, drags(now.from)), at)
      }, HOLD_MS)
    },
    onPointerMove: (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return
      live.current.drag?.move(spot(event))
      act(moved(live.current.press, spot(event)), spot(event))
    },
    onPointerUp: (event: PointerEvent) => act(lifted(live.current.press), spot(event)),
    onPointerCancel: (event: PointerEvent) => act(cancelled(live.current.press), spot(event)),
  }
  return {
    ...pointer,
    /** The four pointer handlers alone, to spread on an element. */
    pointer,
    /** Whether the click now coming is the end of a hold, to be swallowed. */
    held: (event: MouseEvent) => {
      if (!live.current.swallow) return false
      live.current.swallow = false
      event.preventDefault()
      return true
    },
    /** The system's own long press (its menu) under a finger: the hold stands for it. */
    onContextMenu: (event: MouseEvent) => {
      if (live.current.press.phase === 'over' && !live.current.swallow) return false
      event.preventDefault()
      return true
    },
  }
}

/** What each act of the press does to the row. */
const ACTS: {
  readonly [A in HoldAct]: (live: Live, at: Spot, hold: (from: Element) => void) => void
} = {
  none: () => undefined,
  hold: (live, at, hold) => {
    live.row?.setAttribute('data-held', '')
    ACTS.actions(live, at, hold)
  },
  actions: (live, _at, hold) => {
    feelTouch('threshold')
    live.swallow = true
    // The row's actions may open by a click of its own (its ⋯), made before the lift's click
    // is taken.
    if (live.from) hold(live.from)
    swallowNextClick()
  },
  // The finger lifts where it held: its click, whenever it comes, lands on the sheet risen
  // under it, so it is taken.
  lift: () => swallowNextClick(),
  drag: (live, at) => {
    // The actions opened at the hold give way to the drag.
    shutTopSurface()
    live.drag = live.from ? startTouchDrag(live.from, at) : null
  },
  drop: (live, at) => {
    swallowNextClick()
    live.drag?.end(at)
    live.drag = null
  },
  cancel: (live) => {
    if (live.timer !== null) clearTimeout(live.timer)
    live.timer = null
    live.drag?.cancel()
    live.drag = null
  },
}
