/**
 * The hands on a picture shown large (`picture-view.tsx`; the rules are `lib/picture-moves.ts`):
 * it flies out of its small one in the page and back into it, follows one finger or two with no
 * delay, and is taken over by springs from the finger's own speed as it is let go. A finger put
 * down catches it wherever it is, on its way out too. Written on the elements themselves, never
 * through React's state, so a move costs one frame. Under Reduce Motion it comes and goes by a
 * fade; the hands work the same.
 */
import { animate, motionValue } from 'motion/react'

import { feelTouch } from '../lib/feel.ts'
import { project, velocity } from '../lib/fling.ts'
import type { Held, Home, Point, Size } from '../lib/picture-moves.ts'
import {
  carried,
  closerScale,
  fitted,
  freedom,
  homeOf,
  leaves,
  length,
  mostScale,
  PINCHED_SHUT,
  pinched,
  step,
  within,
  zoomed,
} from '../lib/picture-moves.ts'
import { matches } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import type { Finger, FingerMoves } from './picture-fingers.ts'
import { watchFingers } from './picture-fingers.ts'

export interface PictureParts {
  readonly stage: HTMLElement
  readonly picture: HTMLImageElement
  /** What fades as the picture goes: its ground and what stands on it. */
  readonly faded: readonly HTMLElement[]
  /** The small one in the page, which the picture comes out of and goes back into. */
  readonly small: () => HTMLImageElement | null
  /** The fingers already on it, where a pinch of the small one took it up. */
  readonly held: readonly Finger[]
  /** The picture is back in the page: the view may go. */
  readonly gone: () => void
}

export interface PictureHands {
  readonly leave: () => void
  readonly zoom: (ratio: number | 'rest') => void
  readonly drop: () => void
}

const STILL: Point = { x: 0, y: 0 }
const REST: Home = { x: 0, y: 0, scale: 1, cut: STILL }

const reduced = (): boolean => matches('(prefers-reduced-motion: reduce)')

/** The picture's place as values a spring moves and a finger sets, drawn as they change. */
function placed(parts: PictureParts) {
  const values = {
    x: motionValue(0),
    y: motionValue(0),
    scale: motionValue(1),
    veil: motionValue(0),
    /** The picture itself, fainter only where it has no small one to go to. */
    seen: motionValue(1),
    cutX: motionValue(0),
    cutY: motionValue(0),
  }
  const draw = () => {
    const { picture, faded } = parts
    const [x, y, scale] = [values.x.get(), values.y.get(), values.scale.get()]
    const [cutX, cutY] = [values.cutX.get(), values.cutY.get()]
    picture.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    picture.style.clipPath =
      cutX > 0.001 || cutY > 0.001 ? `inset(${cutY * 100}% ${cutX * 100}%)` : ''
    picture.style.opacity = String(values.seen.get())
    for (const each of faded) each.style.opacity = String(values.veil.get())
  }
  const all = Object.values(values)
  const stops = all.map((value) => value.on('change', draw))
  return {
    values,
    now: (): Held => ({ x: values.x.get(), y: values.y.get(), scale: values.scale.get() }),
    put(held: Held, veil = values.veil.get()) {
      values.x.set(held.x)
      values.y.set(held.y)
      values.scale.set(held.scale)
      values.veil.set(veil)
    },
    halt: () => all.forEach((value) => value.stop()),
    drop() {
      all.forEach((value) => value.stop())
      stops.forEach((stop) => stop())
    },
    /** Springs it to `home` from the finger's `speed` (pixels a millisecond). */
    go(
      home: Home,
      veil: number,
      how: { readonly speed?: Point; readonly coasts?: boolean; readonly seen?: number } = {},
    ) {
      const { speed = STILL, coasts = false, seen = 1 } = how
      const spring = reduced() ? MOTION.fade : coasts ? MOTION.coast : MOTION.settle
      return Promise.all([
        animate(values.x, home.x, { ...spring, velocity: speed.x * 1000 }),
        animate(values.y, home.y, { ...spring, velocity: speed.y * 1000 }),
        animate(values.scale, home.scale, spring),
        animate(values.cutX, home.cut.x, spring),
        animate(values.cutY, home.cut.y, spring),
        animate(values.veil, veil, MOTION.item),
        animate(values.seen, seen, MOTION.item),
      ])
    },
  }
}

/** The sizes the moves are measured by, read again as the window changes. */
function sizes(parts: PictureParts) {
  const small = parts.small()
  const natural: Size = {
    width: parts.picture.naturalWidth || small?.naturalWidth || 1,
    height: parts.picture.naturalHeight || small?.naturalHeight || 1,
  }
  const room: Size = { width: parts.stage.clientWidth, height: parts.stage.clientHeight }
  const shown = fitted(natural, room)
  parts.picture.style.width = `${shown.width}px`
  parts.picture.style.height = `${shown.height}px`
  return { room, shown, most: mostScale(natural, shown) }
}

/** Where the picture goes by itself: to rest, closer, home. */
function flights(parts: PictureParts) {
  const place = placed(parts)
  // `least`: what it is let go under to shut; a pinch begun on a small picture starts under it.
  const state = { size: sizes(parts), leaving: false, least: PINCHED_SHUT }

  /** Where the small one lies now, for the picture to lie on it. */
  const over = (): Home | null => {
    const small = parts.small()
    return small && homeOf(small.getBoundingClientRect(), state.size.shown, state.size.room)
  }
  const home = (): Home | null => (reduced() ? null : over())
  const settle = (to: Held, speed: Point = STILL, coasts = false) => {
    const { shown, room, most } = state.size
    const scale = Math.min(most, Math.max(1, to.scale))
    const free = freedom(scale, shown, room)
    const share = scale / to.scale
    const x = within(to.x * share, free.x)
    const y = within(to.y * share, free.y)
    void place.go({ x, y, scale, cut: STILL }, 1, { speed, coasts })
  }
  const leave = (speed: Point = STILL) => {
    if (state.leaving) return
    state.leaving = true
    const now = place.now()
    // Its small one out of sight: it goes on the way it was let go, smaller, as it fades.
    const away = { x: now.x + speed.x * 150, y: now.y + speed.y * 150, scale: now.scale * 0.8 }
    const back = home()
    const to = back ?? { ...(reduced() ? now : away), cut: STILL }
    void place.go(to, 0, { speed, seen: back === null ? 0 : 1 }).then(() => {
      if (state.leaving) parts.gone()
    })
  }
  /** Brings it in: out of its small one, or fading in where it rests. */
  const enter = () => {
    // Taken up by fingers it is under them from the first frame, whatever moves by itself.
    if (parts.held.length > 0) {
      place.put(over() ?? REST, 1)
      state.least = Math.min(PINCHED_SHUT, place.now().scale)
      return
    }
    const from = home()
    if (from === null) place.values.seen.set(0)
    else {
      place.put(from, 0)
      place.values.cutX.set(from.cut.x)
      place.values.cutY.set(from.cut.y)
    }
    void place.go(REST, 1)
  }
  const zoomTo = (around: Point, scale: number) => {
    const now = place.now()
    settle(zoomed(now, around, scale / now.scale))
  }
  return { place, state, settle, leave, enter, zoomTo }
}

type Flights = ReturnType<typeof flights>

/** What the fingers do to the picture while they are down, and as they lift. */
function answers(fly: Flights): FingerMoves {
  const { place, state, settle, leave, zoomTo } = fly
  let past = false
  const middle = (at: Point): Point => ({
    x: at.x - state.size.room.width / 2,
    y: at.y - state.size.room.height / 2,
  })
  const shifted = (by: Point): Held => {
    const now = place.now()
    return { ...now, x: now.x + by.x, y: now.y + by.y }
  }
  return {
    down() {
      place.halt()
      const caught = state.leaving
      state.leaving = false
      past = false
      place.values.seen.set(1)
      return { closer: place.now().scale > 1.01, caught }
    },
    carry(by, at, travelled) {
      const moved = shifted(by)
      const { scale, veil } = carried(length(travelled), state.size.room)
      place.put(zoomed(moved, middle(at), scale / moved.scale), veil)
      const out = leaves(travelled, STILL)
      if (out && !past) feelTouch('threshold')
      past = out
    },
    pan(by) {
      const { shown, room } = state.size
      const now = place.now()
      const free = freedom(now.scale, shown, room)
      const x = step(now.x, by.x, free.x, room.width)
      place.put({ ...now, x, y: step(now.y, by.y, free.y, room.height) })
    },
    pinch(by, at, ratio) {
      const moved = shifted(by)
      const next = zoomed(moved, middle(at), pinched(moved.scale, ratio, state.size.most))
      place.put(next, within(next.scale * 1.6 - 0.6, 1))
    },
    lift(end) {
      const speed = { x: velocity(end.x), y: velocity(end.y) }
      const now = place.now()
      if (end.mode === 'carry' && leaves(end.travelled, speed)) return leave(speed)
      if (end.mode === 'pinch' && now.scale < state.least) return leave(speed)
      state.least = PINCHED_SHUT
      if (end.mode !== 'pan') return settle(end.mode === 'carry' ? REST : now)
      settle({ ...now, x: project(now.x, speed.x), y: project(now.y, speed.y) }, speed, true)
    },
    tap(onPicture, caught) {
      if (caught || !onPicture) leave()
      else settle(place.now())
    },
    twice(at) {
      const { shown, room, most } = state.size
      if (place.now().scale > 1.01) settle(REST)
      else zoomTo(middle(at), closerScale(shown, room, most))
    },
    wheel(by, at, ratio) {
      if (state.leaving) return
      place.halt()
      const { shown, room, most } = state.size
      const now = place.now()
      const scale = Math.min(most, Math.max(1, now.scale * ratio))
      const held = zoomed(now, middle(at), scale / now.scale)
      const free = freedom(scale, shown, room)
      place.put({ x: within(held.x + by.x, free.x), y: within(held.y + by.y, free.y), scale }, 1)
    },
  }
}

/** Puts the picture under the hands and brings it in. */
export function pictureHands(parts: PictureParts): PictureHands {
  const fly = flights(parts)
  fly.enter()
  // One picture, not two: its small one is out of sight until it is back.
  const small = parts.small()
  if (small !== null) small.style.visibility = 'hidden'
  const unwatch = watchFingers(parts.stage, answers(fly), parts.held)
  const resized = () => {
    fly.state.size = sizes(parts)
    if (!fly.state.leaving) fly.settle(fly.place.now())
  }
  window.addEventListener('resize', resized)
  return {
    leave: () => fly.leave(),
    zoom: (ratio) =>
      ratio === 'rest' ? fly.settle(REST) : fly.zoomTo(STILL, fly.place.now().scale * ratio),
    drop() {
      window.removeEventListener('resize', resized)
      if (small !== null) small.style.removeProperty('visibility')
      unwatch()
      fly.place.drop()
    },
  }
}
