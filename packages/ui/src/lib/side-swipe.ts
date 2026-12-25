/**
 * A finger's swipe to the right that is a page's Back, read in one place for every page that goes
 * back so (`workspace/use-page-swipe.ts` for a page over the chat, `controls/stack-swipe.ts` for
 * one in a sheet), a finger's or a trackpad's (`finger.ts`): the drag is read for a few pixels
 * before it is the swipe; up and down stays the page's own scroll, a part that scrolls sideways or
 * takes words keeps its touch (`swipe.ts`), and the screen's edges are the system's Back. What
 * moves, and how far, is the page's.
 */
import { inLeftEdge, inRightEdge } from './edges.ts'
import type { FingerAt, FingerDown } from './finger.ts'
import { watchFinger } from './finger.ts'
import { lifted, type Sample, track, velocity } from './fling.ts'
import { axisOf, takenAt } from './pager.ts'
import { keepFromSheet } from './sheet-owner.ts'

export interface SideSwipe {
  /** Whether a finger that came down there may become the swipe. */
  readonly on: (finger: FingerDown) => boolean
  /** The drag is a swipe to the right: whether the page takes it. */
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

const startsHere = (finger: FingerDown, on: SideSwipe['on']): boolean =>
  !inLeftEdge(finger.x, finger.edges) && !inRightEdge(finger.x, finger.edges) && on(finger)

/** Follows the fingers on `node`, telling `page`, until the answer is called. */
export function watchSideSwipe(node: Document | HTMLElement, page: SideSwipe): () => void {
  let swipe: Swipe | null = null

  /** Fixes whose the drag is by the finger's place now; whether it is the page's. */
  const claim = (now: Swipe, finger: FingerAt): boolean => {
    const dx = finger.x - now.from.x
    const axis = axisOf(dx, finger.y - now.from.y)
    if (axis === null) return false
    now.owned = axis === 'x' && dx > 0 && page.take()
    if (now.owned) now.from.x = takenAt(now.from.x, finger.x)
    return now.owned
  }
  const stop = watchFinger(node, {
    down(finger) {
      swipe = startsHere(finger, page.on)
        ? {
            from: { x: finger.x, y: finger.y },
            owned: null,
            moved: 0,
            samples: [{ at: finger.at, x: finger.x }],
          }
        : null
      return swipe !== null
    },
    move(finger) {
      if (!swipe || !(swipe.owned ?? claim(swipe, finger))) return false
      swipe.moved = finger.x - swipe.from.x
      swipe.samples = track(swipe.samples, { at: finger.at, x: finger.x })
      page.move(swipe.moved)
      return true
    },
    lift(finger) {
      const done = swipe
      swipe = null
      if (done && finger && (done.owned ?? claim(done, finger))) {
        done.moved = finger.x - done.from.x
        done.samples = lifted(done.samples, { at: finger.at, x: finger.x })
      }
      if (done?.owned) page.end(done.moved, velocity(done.samples), false)
    },
    lost() {
      const done = swipe
      swipe = null
      if (done?.owned) page.end(done.moved, 0, true)
    },
  })
  const free = keepFromSheet(node, () => swipe !== null && swipe.owned !== false)
  return () => {
    free()
    stop()
  }
}
