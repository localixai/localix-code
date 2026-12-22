/**
 * What the fingers, the mouse and the wheel do on a picture shown large, told as moves: one finger
 * carries the fitted picture or pans a closer one, two pinch it, a tap and a double tap are told
 * apart from a drag by how far they went. `picture-hands.ts` answers them; nothing here knows
 * where the picture is.
 */
import type { Sample } from '../lib/fling.ts'
import { lifted, track } from '../lib/fling.ts'
import type { Point } from '../lib/picture-moves.ts'
import { length, TAP_PX } from '../lib/picture-moves.ts'
import { COARSE_QUERY, matches } from '../lib/screen.ts'

/** A finger already down as the picture is taken up, where it is. */
export interface Finger extends Point {
  readonly id: number
}

type Mode = 'carry' | 'pan' | 'pinch'

/** A gesture as its last finger lifts. */
interface Lift {
  readonly mode: Mode
  readonly travelled: Point
  readonly x: readonly Sample[]
  readonly y: readonly Sample[]
}

export interface FingerMoves {
  /** A first finger is down: whether the picture is closer than fitted, and was on its way out. */
  readonly down: () => { readonly closer: boolean; readonly caught: boolean }
  readonly carry: (by: Point, at: Point, travelled: Point) => void
  readonly pan: (by: Point) => void
  readonly pinch: (by: Point, at: Point, ratio: number) => void
  readonly lift: (end: Lift) => void
  readonly tap: (onPicture: boolean, caught: boolean) => void
  readonly twice: (at: Point) => void
  readonly wheel: (by: Point, at: Point, ratio: number) => void
}

interface Gesture {
  mode: Mode | null
  readonly closer: boolean
  readonly caught: boolean
  readonly onPicture: boolean
  travelled: Point
  x: Sample[]
  y: Sample[]
}

/** Two taps this near in time are one double tap. */
const TWICE_MS = 300

const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const plus = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })

/** The fingers' middle and how far apart they are. */
function read(fingers: ReadonlyMap<number, Point>): { readonly at: Point; readonly apart: number } {
  const [first = { x: 0, y: 0 }, second] = fingers.values()
  if (second === undefined) return { at: first, apart: 0 }
  const sum = plus(first, second)
  return { at: { x: sum.x / 2, y: sum.y / 2 }, apart: length(minus(first, second)) }
}

function watchPointers(
  stage: HTMLElement,
  moves: FingerMoves,
  held: readonly Finger[],
): Record<string, unknown> {
  const fingers = new Map<number, Point>()
  let gesture: Gesture | null = null
  // A pinch begun on the small picture goes on here, its fingers never lifted.
  for (const { id, x, y } of held) {
    stage.setPointerCapture?.(id)
    fingers.set(id, { x, y })
    const begun = { onPicture: true, travelled: { x: 0, y: 0 }, x: [], y: [] }
    gesture ??= { mode: 'pinch', ...moves.down(), ...begun }
  }
  let tapped = -Infinity

  const down = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (event.button !== 0 || target?.closest('button') || fingers.size === 2) return
    stage.setPointerCapture?.(event.pointerId)
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (gesture !== null) {
      gesture.mode = 'pinch'
      return
    }
    const onPicture = target !== null && target.closest('img') !== null
    gesture = { mode: null, ...moves.down(), onPicture, travelled: { x: 0, y: 0 }, x: [], y: [] }
  }
  const move = (event: PointerEvent) => {
    if (gesture === null || !fingers.has(event.pointerId)) return
    const before = read(fingers)
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const { at, apart } = read(fingers)
    const by = minus(at, before.at)
    gesture.travelled = plus(gesture.travelled, by)
    gesture.x = track(gesture.x, { at: event.timeStamp, x: gesture.travelled.x })
    gesture.y = track(gesture.y, { at: event.timeStamp, x: gesture.travelled.y })
    if (gesture.mode === null) {
      if (length(gesture.travelled) < TAP_PX) return
      gesture.mode = gesture.closer ? 'pan' : 'carry'
    }
    if (gesture.mode === 'carry') moves.carry(by, at, gesture.travelled)
    else if (gesture.mode === 'pan') moves.pan(by)
    else moves.pinch(by, at, before.apart > 0 ? apart / before.apart : 1)
  }
  const tap = (event: PointerEvent, ended: Gesture) => {
    const twice = event.timeStamp - tapped < TWICE_MS && ended.onPicture
    tapped = twice ? -Infinity : event.timeStamp
    if (twice) moves.twice({ x: event.clientX, y: event.clientY })
    else moves.tap(ended.onPicture, ended.caught)
  }
  /** The gesture as its last finger goes; null while another is still down. */
  const ended = (event: PointerEvent): Gesture | null => {
    if (!fingers.delete(event.pointerId) || fingers.size > 0) return null
    const last = gesture
    gesture = null
    return last
  }
  const up = (event: PointerEvent) => {
    // A busy page may hear of no move at all: the way to where the finger lifted is one.
    move(event)
    const last = ended(event)
    if (last === null) return
    const { mode, travelled } = last
    if (mode === null) return tap(event, last)
    const at = event.timeStamp
    const x = lifted(last.x, { at, x: travelled.x })
    moves.lift({ mode, travelled, x, y: lifted(last.y, { at, x: travelled.y }) })
  }
  /** The system took the touch: the picture rests, whatever the finger was about. */
  const lost = (event: PointerEvent) => {
    if (ended(event) === null) return
    moves.lift({ mode: 'pinch', travelled: { x: 0, y: 0 }, x: [], y: [] })
  }
  return { pointerdown: down, pointermove: move, pointerup: up, pointercancel: lost }
}

/** The wheel and a trackpad's pinch, which a browser tells as a wheel held with Control and
 *  WebKit as a gesture of its own. */
function watchWheel(moves: FingerMoves): Record<string, unknown> {
  let before = 1
  const still = { x: 0, y: 0 }
  const wheel = (event: WheelEvent) => {
    event.preventDefault()
    const at = { x: event.clientX, y: event.clientY }
    if (event.ctrlKey) moves.wheel(still, at, Math.exp(-event.deltaY * 0.01))
    else moves.wheel({ x: -event.deltaX, y: -event.deltaY }, at, 1)
  }
  const begin = (event: Event) => {
    event.preventDefault()
    before = 1
  }
  const change = (event: MouseEvent & { readonly scale?: number }) => {
    event.preventDefault()
    // Under a finger the pointers tell the pinch already.
    if (matches(COARSE_QUERY)) return
    const scale = event.scale ?? 1
    moves.wheel(still, { x: event.clientX, y: event.clientY }, scale / before)
    before = scale
  }
  return { wheel, gesturestart: begin, gesturechange: change }
}

/** Tells `moves` what is done on `stage`, until the answer is called. */
export function watchFingers(
  stage: HTMLElement,
  moves: FingerMoves,
  held: readonly Finger[] = [],
): () => void {
  const heard = Object.entries({ ...watchPointers(stage, moves, held), ...watchWheel(moves) }) as [
    string,
    EventListener,
  ][]
  for (const [name, on] of heard) stage.addEventListener(name, on, { passive: false })
  return () => {
    for (const [name, on] of heard) stage.removeEventListener(name, on)
  }
}

/** Tells `begin` the two fingers that come down on `small`, a picture in the page, to be pinched. */
export function watchPinch(
  small: HTMLElement,
  begin: (fingers: readonly Finger[]) => void,
): () => void {
  const down = new Map<number, Finger>()
  const keep = (event: PointerEvent) =>
    down.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
  const on = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return
    keep(event)
    if (down.size !== 2) return
    const both = [...down.values()]
    down.clear()
    begin(both)
  }
  const at = (event: PointerEvent) => {
    if (down.has(event.pointerId)) keep(event)
  }
  const off = (event: PointerEvent) => void down.delete(event.pointerId)
  small.addEventListener('pointerdown', on)
  small.addEventListener('pointermove', at)
  small.addEventListener('pointerup', off)
  small.addEventListener('pointercancel', off)
  return () => {
    small.removeEventListener('pointerdown', on)
    small.removeEventListener('pointermove', at)
    small.removeEventListener('pointerup', off)
    small.removeEventListener('pointercancel', off)
  }
}
