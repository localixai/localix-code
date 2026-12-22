/**
 * A finger's swipe to the right that is a page's Back, read in one place for every page that goes
 * back so (`workspace/use-page-swipe.ts` for a page over the chat, `controls/stack-swipe.ts` for
 * one in a sheet): the touch is read for a few pixels before it is the swipe; up and down stays
 * the page's own scroll, a part that scrolls sideways or takes words keeps its touch (`swipe.ts`),
 * and the screen's edges are the system's Back. What moves, and how far, is the page's.
 */
import { gestureEdges, inLeftEdge, inRightEdge } from './edges.ts'
import { lifted, type Sample, track, velocity } from './fling.ts'
import { axisOf, takenAt } from './pager.ts'
import { keepFromSheet } from './sheet-owner.ts'

export interface SideSwipe {
  /** Whether a finger down on `target` may become the swipe. */
  readonly on: (target: EventTarget | null) => boolean
  /** The touch is a swipe to the right: whether the page takes it. */
  readonly take: () => boolean
  readonly move: (moved: number) => void
  /** Let go `moved` along at `speed` (pixels a millisecond), or lost to the system. */
  readonly end: (moved: number, speed: number, lost: boolean) => void
}

interface Swipe {
  readonly from: { x: number; readonly y: number }
  owned: boolean | null
  moved: number
  samples: Sample[]
}

function startsHere(event: TouchEvent, finger: Touch, on: SideSwipe['on']): boolean {
  const edges = gestureEdges()
  if (inLeftEdge(finger.clientX, edges) || inRightEdge(finger.clientX, edges)) return false
  return event.touches.length === 1 && on(event.target)
}

/** Follows the fingers on `node`, telling `page`, until the answer is called. */
export function watchSideSwipe(node: Document | HTMLElement, page: SideSwipe): () => void {
  let swipe: Swipe | null = null

  /** Fixes whose the touch is by the finger's place now; whether it is the page's. */
  const claim = (now: Swipe, finger: Touch): boolean => {
    const dx = finger.clientX - now.from.x
    const axis = axisOf(dx, finger.clientY - now.from.y)
    if (axis === null) return false
    now.owned = axis === 'x' && dx > 0 && page.take()
    if (now.owned) now.from.x = takenAt(now.from.x, finger.clientX)
    return now.owned
  }
  const begin = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (!finger || !startsHere(event, finger, page.on)) {
      if (swipe?.owned) page.end(swipe.moved, 0, true)
      swipe = null
      return
    }
    const from = { x: finger.clientX, y: finger.clientY }
    swipe = { from, owned: null, moved: 0, samples: [{ at: event.timeStamp, x: finger.clientX }] }
  }
  const move = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (!swipe || !finger || swipe.owned === false) return
    if (swipe.owned === null && !claim(swipe, finger)) return
    if (event.cancelable) event.preventDefault()
    swipe.moved = finger.clientX - swipe.from.x
    swipe.samples = track(swipe.samples, { at: event.timeStamp, x: finger.clientX })
    page.move(swipe.moved)
  }
  const lift = (event: TouchEvent) => {
    const done = swipe
    swipe = null
    const finger = event.changedTouches[0]
    if (done && finger && (done.owned ?? claim(done, finger))) {
      done.moved = finger.clientX - done.from.x
      done.samples = lifted(done.samples, { at: event.timeStamp, x: finger.clientX })
    }
    if (done?.owned) page.end(done.moved, velocity(done.samples), false)
  }
  const lost = () => {
    const done = swipe
    swipe = null
    if (done?.owned) page.end(done.moved, 0, true)
  }
  const heard = [
    ['touchstart', begin, true],
    ['touchmove', move, false],
    ['touchend', lift, true],
    ['touchcancel', lost, true],
  ] as const
  for (const [name, on, passive] of heard)
    node.addEventListener(name, on as EventListener, { passive })
  const free = keepFromSheet(node, () => swipe !== null && swipe.owned !== false)
  return () => {
    free()
    for (const [name, on] of heard) node.removeEventListener(name, on as EventListener)
  }
}
