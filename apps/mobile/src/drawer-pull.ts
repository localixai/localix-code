/**
 * The drawer pulled out by a finger: once a swipe across the chat is the drawer's (`swipe.ts`),
 * the drawer opens and its edge stays under the finger, one to one, by `transform` alone, with
 * the scrim following; past its full width it gives like a rubber band. As the finger lets go,
 * its speed over the last moments (`fling.ts`) settles it open or shut, gliding on from that
 * speed; under reduced motion it lands at once. The hand feels the moment the drawer would stay.
 */
import { useEffect, useRef } from 'react'

import { rubber, settlesOpen, track, velocity, type Sample } from './kit/shared/lib/fling.ts'
import { feel } from './haptics.ts'
import { swipeable, swipeOf, type Point } from './swipe.ts'

/** The phone's own ease for a thing let go: quick from the finger's speed, slow to land. */
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
/** The ease's speed at its start, against its average: a glide begun at the finger's speed. */
const EASE_START = 2.25
const SHORTEST_MS = 160
const LONGEST_MS = 420

const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

function drawerParts(): { sheet: HTMLElement | null; scrim: HTMLElement | null } {
  const sheet = document.querySelector<HTMLElement>(
    '[data-slot="drawer-content"][data-vaul-drawer-direction="left"]',
  )
  const scrims = document.querySelectorAll<HTMLElement>('[data-slot="drawer-overlay"]')
  return { sheet, scrim: scrims[scrims.length - 1] ?? null }
}

/** Puts the drawer `shown` pixels out, with no motion of its own. */
function place(shown: number, width: number): void {
  const { sheet, scrim } = drawerParts()
  if (sheet) {
    sheet.style.animation = 'none'
    sheet.style.transition = 'none'
    sheet.style.transform = `translate3d(${shown - width}px, 0, 0)`
  }
  if (scrim) {
    scrim.style.animation = 'none'
    scrim.style.transition = 'none'
    scrim.style.opacity = String(Math.min(1, Math.max(0, shown / width)))
  }
}

interface Glide {
  /** How far out the drawer is as the finger lets go, and how wide it is. */
  readonly shown: number
  readonly width: number
  /** The finger's speed as it let go, in pixels per millisecond. */
  readonly speed: number
  readonly open: boolean
}

/** Glides the drawer from where the finger left it to open or shut, then `done`. */
function glide({ shown, width, speed, open }: Glide, done: () => void) {
  const { sheet, scrim } = drawerParts()
  const remaining = Math.abs((open ? width : 0) - shown)
  const ms = reduced()
    ? 0
    : Math.min(
        LONGEST_MS,
        Math.max(SHORTEST_MS, (EASE_START * remaining) / Math.max(Math.abs(speed), 0.6)),
      )
  if (!sheet || ms === 0) {
    done()
    return
  }
  const motion = (property: string): string => `${property} ${ms}ms ${EASE}`
  sheet.style.transition = motion('transform')
  sheet.style.transform = `translate3d(${open ? 0 : -width}px, 0, 0)`
  if (scrim) {
    scrim.style.transition = motion('opacity')
    scrim.style.opacity = open ? '1' : '0'
  }
  window.setTimeout(done, ms)
}

/**
 * Gives the open drawer back its own styles, so vaul's drag and close move it from there. Its
 * opening animation would start again from off the screen as the styles come back: it is ended
 * at once, where the finger already put the drawer.
 */
function release(): void {
  const { sheet, scrim } = drawerParts()
  for (const element of [sheet, scrim]) {
    if (!element) continue
    element.style.removeProperty('animation')
    element.style.removeProperty('transition')
    element.style.removeProperty('transform')
    element.style.removeProperty('opacity')
    for (const animation of element.getAnimations()) animation.finish()
  }
}

interface Pull {
  readonly start: Point
  /** The swipe was decided across the page: the drawer follows the finger. */
  pulling: boolean
  samples: Sample[]
  shown: number
  width: number
  stays: boolean
  frame: number
}

/**
 * Pulls the drawer out from a swipe across the page while it is shut: `show` opens it as the
 * swipe is decided, `settle` is told where it came to rest.
 */
export function useDrawerPull(open: boolean, show: () => void, settle: (open: boolean) => void) {
  // The listeners outlive the render that opens the drawer mid-swipe: they read these as they are.
  const latest = useRef({ open, show, settle })
  useEffect(() => {
    latest.current = { open, show, settle }
  })
  useEffect(() => {
    let pull: Pull | null = null
    const begin = (event: TouchEvent): void => {
      const touch = event.touches[0]
      pull =
        !latest.current.open && event.touches.length === 1 && touch && swipeable(event.target)
          ? {
              start: { x: touch.clientX, y: touch.clientY },
              pulling: false,
              samples: [],
              shown: 0,
              width: window.innerWidth,
              stays: false,
              frame: 0,
            }
          : null
    }
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!pull || !touch) return
      const now = { x: touch.clientX, y: touch.clientY }
      if (!pull.pulling) {
        const swipe = swipeOf(pull.start, now)
        if (swipe === null) return
        if (swipe === 'page') {
          pull = null
          return
        }
        pull.pulling = true
        latest.current.show()
      }
      if (event.cancelable) event.preventDefault()
      const current = pull
      current.samples = track(current.samples, { at: event.timeStamp, x: now.x })
      const offset = now.x - current.start.x
      current.width = drawerParts().sheet?.offsetWidth || window.innerWidth
      current.shown =
        Math.min(offset, current.width) + rubber(offset - current.width, current.width)
      // Felt as the drawer passes half its width, the point past which it stays; once each way.
      const stays = current.shown >= current.width / 2
      if (stays && !current.stays) feel('threshold')
      current.stays = stays
      cancelAnimationFrame(current.frame)
      current.frame = requestAnimationFrame(() => place(current.shown, current.width))
    }
    const end = (): void => {
      const done = pull
      pull = null
      if (!done?.pulling) return
      cancelAnimationFrame(done.frame)
      const speed = velocity(done.samples)
      const stays = settlesOpen(done.shown, speed, done.width)
      // A flick that keeps it open from short of half is felt as it lets go.
      if (stays && !done.stays) feel('threshold')
      const from = Math.min(done.width, done.shown)
      glide({ shown: from, width: done.width, speed, open: stays }, () => {
        if (stays) release()
        latest.current.settle(stays)
      })
    }
    document.addEventListener('touchstart', begin, { passive: true })
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', end, { passive: true })
    document.addEventListener('touchcancel', end, { passive: true })
    return () => {
      document.removeEventListener('touchstart', begin)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', end)
    }
  }, [])
}
