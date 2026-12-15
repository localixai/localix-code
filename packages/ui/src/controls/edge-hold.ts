/**
 * A hold of an edge that sizes a part (the side, the chat, a split), from the press to the letting
 * go. The pointer is followed on the page, not on the edge, so the hold outlives the edge itself:
 * a part that may be put away (the side) goes when it is pulled [`PAST`] beyond its least width,
 * the edge with it, and the same hold brings it back when the pointer comes back [`PAST`] from
 * where it went, at its least, then following the pointer; from the shut rail's edge a hold begins
 * with the part away and pulls it out. Once back, it goes again only [`PAST`] short of where it
 * came. While a part goes or comes the panes glide (nothing is held then, `held-resize.ts`); once
 * it stands, the panes follow the pointer with no glide.
 */
import { holdResize, releaseResize } from '../lib/held-resize.ts'

/** How far past its least width a part is pulled before it goes, and back before it comes. */
export const PAST = 32
/** How long a part that came back glides into its place before the edge is held again. */
const COMING_MS = 250

/** Which way each kind of edge grows its part: the sign of the pointer's travel, and its axis. */
export const GROWS = {
  right: { sign: 1, y: false },
  left: { sign: -1, y: false },
  down: { sign: 1, y: true },
  up: { sign: -1, y: true },
} as const

export type Grows = keyof typeof GROWS

export interface EdgeHold {
  /** The pointer's place along the edge's axis as it was taken, and the part's width then. */
  readonly at: number
  readonly width: number
  readonly min: number
  readonly max: number
  readonly grows: Grows
  readonly set: (width: number) => void
  /** Told once as the hold ends, with the width the part was left at. */
  readonly done?: ((width: number) => void) | undefined
}

/** A part that may be put away while held: `put(true)` puts it away, `put(false)` shows it;
 *  `now`, whether it is away as the hold begins. */
export interface Away {
  readonly put: (away: boolean) => void
  readonly now: boolean
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Takes hold of an edge at the pointer's press; it ends as the pointer is let go (or found let
 *  go: a mouse moving with no button down), and answers a way to end it sooner. */
export function holdEdge(hold: EdgeHold, away?: Away): () => void {
  const { sign, y } = GROWS[hold.grows]
  const look = y ? 'lx-resizing-y' : 'lx-resizing'
  let gone = away?.now ?? false
  // In the width the pointer asks for: below `line` the part goes, above `back` it comes. Each is
  // PAST from where it last came or went, so a pointer that stops on one never makes it flicker.
  let line = hold.min - PAST
  let back = hold.width + PAST
  // The width the part had as the hold found it out; none where it began away (the rail).
  const start = gone ? null : hold.width
  let last = start
  let held = false
  let cameAt = Number.NEGATIVE_INFINITY
  const grip = (on: boolean) => {
    if (on === held) return
    held = on
    if (on) holdResize()
    else releaseResize()
  }
  document.documentElement.classList.add(look)
  grip(!gone)
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    window.removeEventListener('blur', end)
    document.documentElement.classList.remove(look)
    grip(false)
    if (last !== null) hold.done?.(last)
  }
  const move = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      end()
      return
    }
    const to = y ? event.clientY : event.clientX
    const wanted = hold.width + sign * (to - hold.at)
    if (away !== undefined && !gone && wanted < line) {
      gone = true
      back = wanted + PAST
      // It goes at the width the hold found it at, and comes back at it after the hold.
      if (start !== null) {
        last = start
        hold.set(start)
      }
      grip(false)
      away.put(true)
      return
    }
    if (gone) {
      if (away === undefined || wanted <= back) return
      gone = false
      line = Math.min(hold.min, wanted) - PAST
      cameAt = performance.now()
      away.put(false)
    } else if (performance.now() - cameAt >= COMING_MS) grip(true)
    last = Math.round(clamp(wanted, hold.min, hold.max))
    hold.set(last)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  window.addEventListener('blur', end)
  return end
}
