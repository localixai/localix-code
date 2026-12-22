/**
 * A swipe to the right across a sheet's page (`sheet-stack.tsx`) is its Back, as it is across a
 * page over the chat: the page goes with the finger and fades as the one under comes in, and let
 * go past half, or on a flick, it is gone; else it returns. A step inside the page (a computer's
 * Log), whose page before is not drawn, gives way a quarter as far. The finger is read by
 * `lib/side-swipe.ts`; the places are the motion values the stack's own pages move by, so a page
 * swiped and one sent by its arrow come to rest the same way.
 */
import type { MotionValue } from 'motion/react'
import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { PAGE_GIVE, pageGoesBack } from '../lib/page-back.ts'
import { watchSideSwipe } from '../lib/side-swipe.ts'
import { swipeable } from '../lib/swipe.ts'
import { MOTION } from '../motion/transitions.ts'

/** Where a page stands and how much of it shows. */
export interface StackPlace {
  readonly x: MotionValue<number>
  readonly opacity: MotionValue<number>
}

export function useStackPlace(x: number, opacity: number): StackPlace {
  return { x: useMotionValue(x), opacity: useMotionValue(opacity) }
}

const clamped = (share: number): number => Math.min(1, Math.max(0, share))

export interface StackSwipe {
  readonly node: RefObject<HTMLElement | null>
  readonly place: StackPlace
  /** The page under it, which stands `shift` to the side while covered. */
  readonly under: StackPlace | null
  readonly shift: number
  /** Whether Back is a step inside the page, which stays. */
  readonly inner: boolean
  readonly back: () => void
}

/** Puts both pages where a finger `moved` along a page `width` wide has them. */
function follow(at: StackSwipe, moved: number, width: number): void {
  const along = Math.max(moved, 0)
  if (at.inner || at.under === null) {
    at.place.x.set(along * PAGE_GIVE)
    return
  }
  const share = clamped(along / width)
  at.place.x.set(along)
  // One goes before the other comes, so two pages' words never show over each other.
  at.place.opacity.set(clamped(1 - share * 2))
  at.under.x.set(-at.shift * (1 - share))
  at.under.opacity.set(clamped(share * 2 - 0.6))
}

/** Takes the finger on the page while `on`: it stands on top. */
export function useStackSwipe(on: boolean, swipe: StackSwipe): void {
  const still = useReducedMotion() === true
  const latest = useRef(swipe)
  latest.current = swipe
  const { node } = swipe
  useEffect(() => {
    const page = node.current
    if (!on || page === null) return undefined
    let past = false
    const rest = (goes: boolean, speed: number) => {
      const at = latest.current
      const whole = !at.inner && at.under !== null
      if (goes && !whole) at.back()
      const away = goes && whole
      const spring = still ? { duration: 0 } : { ...MOTION.settle, velocity: speed * 1000 }
      const fade = still ? { duration: 0 } : MOTION.out
      const moves = [animate(at.place.x, away ? page.clientWidth : 0, spring)]
      if (whole && at.under !== null) {
        moves.push(
          animate(at.place.opacity, away ? 0 : 1, fade),
          animate(at.under.x, away ? 0 : -at.shift, still ? fade : MOTION.settle),
          animate(at.under.opacity, away ? 1 : 0, fade),
        )
      }
      if (away) void Promise.all(moves).then(at.back)
    }
    return watchSideSwipe(page, {
      on: (target) => swipeable(target, page),
      take: () => {
        past = false
        return true
      },
      move(moved) {
        follow(latest.current, moved, page.clientWidth)
        const out = pageGoesBack(moved, 0, page.clientWidth)
        if (out !== past) feelTouch('threshold')
        past = out
      },
      end: (moved, speed, lost) =>
        rest(!lost && pageGoesBack(moved, speed, page.clientWidth), speed),
    })
  }, [on, node, still])
}
