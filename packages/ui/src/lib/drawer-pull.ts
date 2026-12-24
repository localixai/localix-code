/**
 * The drawer pulled by a finger: once a swipe across the page is the drawer's (`swipe.ts`), the
 * drawer opens and the chat it lies under slides aside with the finger, one to one, by `transform`
 * alone, while the drawer comes in under it at a third of that pace and clears (`UNDER`, as
 * `styles/drawer.css` rests it); past its full width it gives like a rubber band. As the
 * finger lets go, its speed over the last moments (`fling.ts`) settles it open or shut, gliding
 * on from that speed by the one settling ease; under reduced motion it lands at once. The hand
 * feels the moment the drawer would stay, once each way.
 *
 * A drawer that stays in the page while shut (the workspace's on a phone) is swiped shut here
 * the same way; one that leaves the page has a drag of its own and is only pulled out.
 */
import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

import { feelTouch } from './feel.ts'
import { reducedMotion } from './screen.ts'
import { holdKeepsFinger } from './use-hold.ts'
import { glideMs, reach, SETTLE_EASE, settlesOpen, track, velocity, type Sample } from './fling.ts'
import { type Point, shutOf, shuttable, swipeable, swipeOf } from './swipe.ts'

export interface DrawerParts {
  readonly sheet: HTMLElement | null
  /** What the drawer pushes aside as it opens: the chat's body and its top line. */
  readonly pushed: readonly HTMLElement[]
}

export interface PullAt {
  readonly open: boolean
  /** The swipe across the page is decided: the drawer opens under the finger. */
  readonly show: () => void
  /** Where the drawer came to rest as the finger let go. */
  readonly settle: (open: boolean) => void
  /** The drawer and what it pushes, as they are in the page now. */
  readonly parts: () => DrawerParts
  /** The drawer stays in the page while shut: it is swiped shut here too, its styles given back. */
  readonly kept: boolean
}

/**
 * How far left the shut drawer waits under the chat, as a share of its width, and how dim: it
 * comes in at this share of the finger's pace and clears as it comes.
 */
export const UNDER = 0.3
const UNDER_OPACITY = 0.5

/** The drawer's and the chat's styles with `shown` pixels of `width` out. */
export function placesAt(shown: number, width: number) {
  const share = Math.min(1, Math.max(0, shown / width))
  return {
    sheet: `translate3d(${Math.round((shown - width) * UNDER)}px, 0, 0)`,
    opacity: String(UNDER_OPACITY + (1 - UNDER_OPACITY) * share),
    pushed: `translate3d(${Math.round(shown)}px, 0, 0)`,
  }
}

/**
 * Marks an element as the finger's: `data-pulled` holds its own animation off until it is let go,
 * `data-still` its transitions while it goes one to one (`styles/motion.css`).
 */
const still = (element: HTMLElement): void => {
  element.setAttribute('data-pulled', '')
  element.setAttribute('data-still', '')
}

/** Lets an element glide in `transition`, still with no animation of its own. */
const glides = (element: HTMLElement, transition: string): void => {
  element.style.transition = transition
  element.removeAttribute('data-still')
}

/** Puts the drawer `shown` pixels out, with no motion of its own. */
export function place({ sheet, pushed }: DrawerParts, shown: number, width: number): void {
  const at = placesAt(shown, width)
  if (sheet) {
    still(sheet)
    sheet.style.transform = at.sheet
    sheet.style.opacity = at.opacity
  }
  for (const part of pushed) {
    still(part)
    part.style.transform = at.pushed
  }
}

/** Where a drag let go is headed: the drawer, where the finger left it, its speed and its rest. */
interface Release {
  readonly parts: DrawerParts
  readonly drag: Drag
  readonly speed: number
  readonly open: boolean
}

/** Sets the drawer gliding to `shown` pixels out in `ms`. */
export function glideTo(
  { sheet, pushed }: DrawerParts,
  shown: number,
  width: number,
  ms: number,
): void {
  const motion = (...properties: string[]): string =>
    properties.map((property) => `${property} ${ms}ms ${SETTLE_EASE}`).join(', ')
  const at = placesAt(shown, width)
  if (sheet) {
    glides(sheet, motion('transform', 'opacity'))
    sheet.style.transform = at.sheet
    sheet.style.opacity = at.opacity
  }
  for (const part of pushed) {
    glides(part, motion('transform'))
    part.style.transform = at.pushed
  }
}

/** Glides the drawer from where the finger left it to open or shut at its speed, then `done`. */
function glide({ parts, drag, speed, open }: Release, done: () => void): number | null {
  const shown = Math.min(drag.width, drag.shown)
  const ms = glideMs((open ? drag.width : 0) - shown, speed, reducedMotion())
  if (!parts.sheet || ms === 0) {
    done()
    return null
  }
  glideTo(parts, open ? drag.width : 0, drag.width, ms)
  return window.setTimeout(done, ms)
}

/**
 * Gives the drawer back its own styles where the finger left it: with no motion of its own, so
 * nothing plays again from where its styles would start, and its animations ended at once.
 */
export function release({ sheet, pushed }: DrawerParts): void {
  for (const element of [sheet, ...pushed]) {
    if (!element) continue
    element.setAttribute('data-still', '')
    element.removeAttribute('data-pulled')
    for (const name of ['transform', 'opacity']) element.style.removeProperty(name)
    for (const animation of element.getAnimations()) animation.finish()
    // Read once with no motion, so the styles' own transition starts only from here.
    void element.getBoundingClientRect()
    element.style.removeProperty('transition')
    element.removeAttribute('data-still')
  }
}

/** A drag of the drawer by one finger, from its start to where it is now. */
export interface Drag {
  readonly start: Point
  /** How far out the drawer was as the finger came down: shut (0) or open (its width). */
  readonly base: number
  decided: boolean
  samples: Sample[]
  shown: number
  width: number
  stays: boolean
  frame: number
}

/** A drag from `start`, down `at`, the drawer `base` pixels out of `width`: not decided yet. */
export function dragFrom(start: Point, base: number, width: number, at = 0): Drag {
  const samples = [{ at, x: start.x }]
  return { start, base, decided: false, samples, shown: base, width, stays: base > 0, frame: 0 }
}

/** A page over the chat (Settings) takes a swipe to the right as its Back, never the drawer's
 *  (`workspace/use-page-swipe.ts`): the drawer opens from the chat alone. */
const onPage = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('.lx-layer-main') !== null

/** A drag that may become the drawer's, from where the finger of `event` came down; null: none. */
function dragOf(event: TouchEvent, at: PullAt): Drag | null {
  const touch = event.touches[0]
  if (event.touches.length !== 1 || !touch) return null
  const sheet = at.open ? at.parts().sheet : null
  const width = sheet?.offsetWidth || window.innerWidth
  const takes = at.open
    ? at.kept && sheet !== null && shuttable(event.target, sheet)
    : swipeable(event.target) && !onPage(event.target)
  if (!takes) return null
  const start = { x: touch.clientX, y: touch.clientY }
  return dragFrom(start, at.open ? width : 0, width, event.timeStamp)
}

/**
 * Where the finger lifted: the lift's own point, since the moves before it may not carry the
 * last stretch (a quick flick's last move comes folded into its lift); null when it has none.
 * A lift where the last move was adds nothing: the drag is let go as its moves left it.
 */
export function liftedAt(touches: ArrayLike<{ clientX: number; clientY: number }>): Point | null {
  const touch = touches[0]
  return touch ? { x: touch.clientX, y: touch.clientY } : null
}

/** Whether the drawer the finger let go comes to rest open: by its place and its speed. */
export const restsOpen = (drag: Drag): boolean =>
  settlesOpen(drag.shown, velocity(drag.samples), drag.width)

/** Follows the finger at `now`; false once the drag is the page's after all. */
export function follow(drag: Drag, now: Point, stamp: number, at: PullAt): boolean {
  if (!drag.decided) {
    const swipe = drag.base === 0 ? swipeOf(drag.start, now) : shutOf(drag.start, now)
    if (swipe === null) return true
    if (swipe === 'page') return false
    drag.decided = true
    if (drag.base === 0) at.show()
  }
  drag.samples = track(drag.samples, { at: stamp, x: now.x })
  drag.width = at.parts().sheet?.offsetWidth || drag.width
  drag.shown = reach(drag.base + now.x - drag.start.x, drag.width)
  // Felt as the drawer passes half its width, the point past which it stays; once each way.
  const stays = drag.shown >= drag.width / 2
  if (stays !== drag.stays) feelTouch('threshold')
  drag.stays = stays
  // Placed at once where the drawer is in the page, and again on the frame for one that is only
  // coming into it as it opens.
  place(at.parts(), drag.shown, drag.width)
  cancelAnimationFrame(drag.frame)
  drag.frame = requestAnimationFrame(() => place(at.parts(), drag.shown, drag.width))
  return true
}

/**
 * The drag as the finger lifts at `lift`; whether it is the drawer's. A page too busy to be told a
 * quick flick's moves hears only where the finger came down and where it left: the lift decides
 * then, and the way between the two gives the flick its speed.
 */
export function liftOff(drag: Drag, lift: Point | null, stamp: number, at: PullAt): boolean {
  if (lift && lift.x !== drag.samples.at(-1)?.x && !follow(drag, lift, stamp, at)) return false
  return drag.decided
}

/**
 * Where a drag the page lost comes to rest: where it began. The system takes a touch it decides
 * is its own (the Back gesture from an edge) by cancelling it, and the drawer must not settle by
 * a place and a speed that were the system's.
 */
export const restsAfterCancel = (drag: Drag): boolean => drag.base > 0

/** Settles the drawer the finger let go: open or shut by its place and its speed. */
function letGo(drag: Drag, at: PullAt, cancelled = false): number | null {
  cancelAnimationFrame(drag.frame)
  const speed = cancelled ? 0 : velocity(drag.samples)
  const stays = cancelled ? restsAfterCancel(drag) : restsOpen(drag)
  // A flick that settles it the other way from where it stands is felt as it lets go.
  if (stays !== drag.stays) feelTouch('threshold')
  const parts = at.parts()
  return glide({ parts, drag, speed, open: stays }, () => {
    flushSync(() => at.settle(stays))
    if (stays || at.kept) release(parts)
  })
}

/** Pulls the drawer out from a swipe across the page, and swipes a kept drawer shut. */
export function useDrawerPull(at: PullAt): void {
  // The listeners outlive the render that opens the drawer mid-swipe: they read these as they are.
  const latest = useRef(at)
  useEffect(() => {
    latest.current = at
  })
  useEffect(() => {
    let drag: Drag | null = null
    let glideTimer: number | null = null
    const cancelPending = (): void => {
      if (drag !== null) {
        cancelAnimationFrame(drag.frame)
        drag = null
      }
      if (glideTimer !== null) {
        clearTimeout(glideTimer)
        glideTimer = null
      }
    }
    const settle = (done: Drag, cancelled = false): void => {
      if (glideTimer !== null) clearTimeout(glideTimer)
      glideTimer = letGo(done, latest.current, cancelled)
    }
    const begin = (event: TouchEvent): void => {
      cancelPending()
      drag = dragOf(event, latest.current)
    }
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!drag || !touch) return
      // A held row's move is its drag (`use-hold.ts`), never the drawer's.
      if (holdKeepsFinger() && !drag.decided) {
        cancelAnimationFrame(drag.frame)
        drag = null
        return
      }
      const now = { x: touch.clientX, y: touch.clientY }
      if (!follow(drag, now, event.timeStamp, latest.current)) {
        cancelAnimationFrame(drag.frame)
        drag = null
      } else if (drag.decided && event.cancelable) {
        event.preventDefault()
      }
    }
    const end = (event: TouchEvent): void => {
      const done = drag
      drag = null
      if (!done || (!done.decided && holdKeepsFinger())) return
      const lift = liftedAt(event.changedTouches)
      if (liftOff(done, lift, event.timeStamp, latest.current)) settle(done)
    }
    const cancel = (): void => {
      const done = drag
      drag = null
      if (done?.decided) settle(done, true)
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', end, { passive: true })
    document.addEventListener('touchcancel', cancel, { passive: true })
    return () => {
      cancelPending()
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', cancel)
    }
  }, [])
}
