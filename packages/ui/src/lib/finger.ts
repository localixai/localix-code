/**
 * One finger's drag across a part of the page, read in one place for every swipe the page takes
 * itself (the drawer, its pages, a page's Back): a finger on a screen, or two pushing a trackpad
 * with the pointer over the part (`trackpad.ts`), so a window narrowed to a phone's width moves
 * under a trackpad as a phone does under a hand. Whose the drag is, and what moves, is the part's.
 *
 * A trackpad's push starts wherever the pointer is: no strip at the screen's edge is the system's
 * there, and no words are selected by it, so a field takes no swipe away.
 */
import type { Edges } from './edges.ts'
import { gestureEdges } from './edges.ts'
import type { Told, Turn } from './trackpad.ts'
import { Pushes, SILENCE_MS } from './trackpad.ts'

/** Where the finger is, and when. */
export interface FingerAt {
  readonly x: number
  readonly y: number
  readonly at: number
}

/** A finger that came down. */
export interface FingerDown extends FingerAt {
  readonly target: EventTarget | null
  /** The strips at the screen's edges it must leave to the system. */
  readonly edges: Edges
  readonly trackpad: boolean
}

export interface FingerHands {
  /** The finger came down: whether the drag may become the part's. */
  readonly down: (finger: FingerDown) => boolean
  /** It moved: whether the drag is the part's now, and so not the browser's. */
  readonly move: (finger: FingerAt) => boolean
  /** It lifted: at a place the moves may not have told, or null where the last move was. */
  readonly lift: (finger: FingerAt | null) => void
  /** The drag was taken away: by the system, or by a second finger. */
  readonly lost: () => void
}

const HEARD = { passive: true } as const
/** Heard so that the part can keep the drag from the browser. */
const KEPT = { passive: false } as const

const placeOf = (finger: Touch, event: Event): FingerAt => ({
  x: finger.clientX,
  y: finger.clientY,
  at: event.timeStamp,
})

function watchTouch(node: Document | HTMLElement, hands: FingerHands): () => void {
  let held = false
  const lose = () => {
    if (held) hands.lost()
    held = false
  }
  const begin = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (event.touches.length !== 1 || !finger) return lose()
    const from = { target: event.target, edges: gestureEdges(), trackpad: false }
    held = hands.down({ ...placeOf(finger, event), ...from })
  }
  const move = (event: TouchEvent) => {
    const finger = event.touches[0]
    if (held && finger && hands.move(placeOf(finger, event)) && event.cancelable)
      event.preventDefault()
  }
  const lift = (event: TouchEvent) => {
    const finger = event.changedTouches[0]
    if (held) hands.lift(finger ? placeOf(finger, event) : null)
    held = false
  }
  const types = {
    touchstart: [begin, HEARD],
    touchmove: [move, KEPT],
    touchend: [lift, HEARD],
    touchcancel: [lose, HEARD],
  } as const
  const all = Object.entries(types) as [string, readonly [EventListener, AddEventListenerOptions]][]
  for (const [type, [heard, how]] of all) node.addEventListener(type, heard, how)
  return () => {
    for (const [type, [heard]] of all) node.removeEventListener(type, heard)
  }
}

const NO_EDGES: Edges = { left: 0, right: 0 }
/** `WheelEvent.deltaMode` in lines, and what a line is worth in pixels. */
const LINES = 1
const LINE_PX = 16
/** A turn is told once it is over: the first began a frame before. */
const FRAME_MS = 16
/** Fingers still this long as they lift threw nothing. */
const STILL_MS = 50

/** What the window says of the fingers on the trackpad (`data-trackpad`). */
function told(): Told {
  const said = document.documentElement.dataset['trackpad']
  return said === 'down' || said === 'up' ? said : null
}

/** Hears the window tell of the fingers: from a page's first turn on, so a phone never listens. */
function hearFingers(heard: () => void): MutationObserver {
  const watch = new MutationObserver(heard)
  watch.observe(document.documentElement, { attributeFilter: ['data-trackpad'] })
  return watch
}

/** The turn as a finger's move: the page goes the way the finger does, so against the wheel's. */
function turnOf(event: WheelEvent): Turn {
  const unit = event.deltaMode === LINES ? LINE_PX : 1
  return { dx: -event.deltaX * unit, dy: -event.deltaY * unit, at: event.timeStamp }
}

function watchTrackpad(node: Document | HTMLElement, hands: FingerHands): () => void {
  const pushes = new Pushes()
  let from: FingerAt | null = null
  let place: FingerAt | null = null
  /** The part may take the push; it has it. */
  let may = false
  let has = false
  let silence: ReturnType<typeof setTimeout> | undefined
  let said: MutationObserver | null = null

  const lift = () => {
    clearTimeout(silence)
    pushes.lift()
    const last = place
    place = null
    if (last === null || !may) return
    const now = performance.now()
    if (told() !== null && now - last.at > STILL_MS) hands.move({ ...last, at: now })
    hands.lift(null)
  }
  const begin = (event: WheelEvent, at: number) => {
    if (place !== null) lift()
    from = { x: event.clientX, y: event.clientY, at: at - FRAME_MS }
    place = from
    has = false
    may = hands.down({ ...from, target: event.target, edges: NO_EDGES, trackpad: true })
  }
  const follow = (turn: Turn) => {
    if (from === null || place === null) return
    // A push may be told as longer than any finger's way: never past the window's own width.
    const across = place.x + turn.dx - from.x
    const x = from.x + Math.max(-innerWidth, Math.min(innerWidth, across))
    place = { x, y: place.y + turn.dy, at: turn.at }
    has = may && hands.move(place)
    clearTimeout(silence)
    if (told() === null) silence = setTimeout(lift, SILENCE_MS)
  }
  const turned = (event: WheelEvent) => {
    // With Control it is a pinch.
    if (event.ctrlKey) return
    said ??= hearFingers(lift)
    const turn = turnOf(event)
    const step = pushes.read(turn, told())
    if (step === 'begin') begin(event, turn.at)
    if (step === 'begin' || step === 'move') follow(turn)
    else if (step === 'end') lift()
    // The browser asks once, at a push's first turn, whether the page keeps it: one that goes
    // sideways is kept until its axis is fixed, else the list under it scrolls beside the swipe.
    const across = Math.abs(turn.dx) > Math.abs(turn.dy)
    const sideways = place !== null && may && across
    // The fingers lifted, the page keeps the glide of its own swipe and no more: an upright turn is
    // the list's, a mouse's wheel above all, which no window tells of.
    const taken = has && (place !== null || across)
    if ((taken || sideways) && event.cancelable) event.preventDefault()
  }
  node.addEventListener('wheel', turned as EventListener, KEPT)
  return () => {
    clearTimeout(silence)
    said?.disconnect()
    node.removeEventListener('wheel', turned as EventListener)
  }
}

/** Tells `hands` of each drag that starts on `node`, until the answer is called. */
export function watchFinger(node: Document | HTMLElement, hands: FingerHands): () => void {
  const stops = [watchTouch(node, hands), watchTrackpad(node, hands)]
  return () => {
    for (const stop of stops) stop()
  }
}
