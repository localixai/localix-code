/** Where everything of the shelf stands, at rest and open: one table for its outline, its marks and the card. In the shelf's own measures (`shelf-shape.ts`). Pure. */
import type { Edge } from '../lib/screen-edge.ts'
import type { Stage } from './shelf-item.ts'
import { MOST } from './shelf-item.ts'
import { CHAT_AIR, placed, TIP } from './shelf-shape.ts'

/** From one mark to the next. `count` below is of them all, the way to the chat with them. */
export const PITCH = 38
const PITCH_REST = 14
/** From an end of the body to the first of them, the shoulder with it. */
const END = 35

const DEPTH = 44
/** At rest: a hairline with nothing going on, and with something a tab as large as what says it (`shelf-digest.tsx`). */
const IDLE = { deep: 4, long: 46 } as const
const BUSY = { upright: { deep: 25, long: 66 }, flat: { deep: 18, long: 78 } } as const
/** What the pointer is to hit at rest is never less than that. */
const HIT = 10
/** On a call it is a little bar at rest as well, with the voice and the clock in it. */
const DEPTH_LIVE = 30
const LONG_LIVE = { upright: 118, flat: 136 } as const
/** Between the call's own marks and the sessions. */
const APART = 14
/** The marks stand a little nearer to the edge than to the body's own side, as their weight is seen. */
const ACROSS = 21
const ACROSS_REST = 3

const mix = (from: number, to: number, share: number): number => from + (to - from) * share

/** The card, from the edge; upright it lies beside the shelf, else under it. */
const CARD = { wide: 300, high: 94, asks: 132 } as const
/** The words of a call, beside the bar it is at rest. */
const WORDS = { wide: 276, high: 60 } as const
/** Between the body and what stands beside it. */
const BESIDE = 7
/** Where that begins: by the open shelf, or by the bar a call is at rest. */
export const FROM = { open: DEPTH + BESIDE, live: DEPTH_LIVE + BESIDE } as const
/** Round all of it, for what a spring runs past its end and the shadow. */
const AIR = 24

const isUpright = (edge: Edge): boolean => edge === 'left' || edge === 'right'

/** The card's measures on that edge, its tip with them; `asks`: how much of it is one with answers under its words, 0 to 1. */
export const cardOf = (edge: Edge, asks = 1): { readonly deep: number; readonly long: number } => {
  const high = mix(CARD.high, CARD.asks, asks)
  return isUpright(edge) ? { deep: CARD.wide, long: high } : { deep: high + TIP, long: CARD.wide }
}

/** The measures of a call's words on that edge. */
export const wordsOf = (edge: Edge): { readonly deep: number; readonly long: number } =>
  isUpright(edge)
    ? { deep: WORDS.wide, long: WORDS.high }
    : { deep: WORDS.high + TIP, long: WORDS.wide }

/** `first`: so many of them are the call's own, and stand apart. */
const ownOf = (count: number, first = 0): number =>
  2 * END + count * PITCH + (first > 0 ? APART : 0)

/** How long and how deep the window is that all of it has room in, with as many marks as there can be. A window is moved a moment before or
 *  after its page is drawn, so this one never changes: not as the shelf opens, nor as a session comes. */
export function roomOf(edge: Edge): Room {
  const { deep, long } = cardOf(edge)
  return { deep: FROM.open + deep + AIR, long: Math.max(ownOf(MOST + 4, 3), long) + 2 * AIR }
}

/** So much of the room, about its middle, is ever drawn in with that many marks: the body, and the card at its last one. */
export const spanOf = (edge: Edge, count: number): number =>
  Math.max(ownOf(count, 3), (count - 1) * PITCH + cardOf(edge).long)

/** The room as the page lays it out. */
export const sizeOf = (
  edge: Edge,
  { deep, long }: { readonly deep: number; readonly long: number },
): { readonly width: number; readonly height: number } =>
  isUpright(edge) ? { width: deep, height: long } : { width: long, height: deep }

/** A notch in the middle of the edge: how deep it is, and how long along that. It is as black as the shelf, which goes on from it. */
export interface Notch {
  readonly deep: number
  readonly long: number
}

/** So much longer than the notch the body is, its shoulders with it, so that none of the notch's own outline is seen beside it. */
const ROUND_NOTCH = 50
/** At rest what goes on is said on both sides of the notch: so much of the body is on each, and there is the middle of that. */
const WING = { long: 50, middle: 17 } as const

/** How long and how deep the place is that the shelf stands in. */
export interface Room {
  readonly deep: number
  readonly long: number
  /** So much at the far end is another's, and an open chat leaves it clear. */
  readonly dock?: number
  readonly notch?: Notch | null
}

/** So deep a room has place for an open chat on that edge, with what a spring runs past its end and the shadow. */
export const deepOf = (edge: Edge): number => (isUpright(edge) ? 600 : 800)

/** As tall as an open chat may be there. */
export const tallOf = (edge: Edge, { deep, long, dock = 0, notch }: Room): number =>
  isUpright(edge)
    ? long - dock - 2 * CHAT_AIR
    : deep - (notch?.deep ?? 0) - FROM.open - TIP - CHAT_AIR

/** All there is on it: how many marks, and where along the edge its middle is. */
export interface Full {
  readonly count: number
  readonly middle: number
  /** So many of the first are a call's own. */
  readonly first?: number
  /** All of it begins past that. */
  readonly notch?: Notch | null
}

interface Extent {
  readonly deep: number
  readonly long: number
}
const between = (from: Extent, to: Extent, share: number): Extent => ({
  deep: mix(from.deep, to.deep, share),
  long: mix(from.long, to.long, share),
})

/** The body at rest: as it is with nothing going on, with something, and on a call. With nothing it is behind the notch where there is one. */
function restsOf(edge: Edge, notch: Notch | null) {
  const side = isUpright(edge) ? 'upright' : 'flat'
  const bar = { deep: DEPTH_LIVE, long: LONG_LIVE[side] }
  if (notch === null) return { idle: IDLE, busy: BUSY[side], bar }
  const { deep, long } = notch
  return {
    idle: { deep: deep - 3, long: long - 24 },
    busy: { deep, long: long + 2 * WING.long },
    bar: { deep: deep + bar.deep, long: Math.max(bar.long, long + ROUND_NOTCH) },
  }
}

/** The body as it is `open`, 0 at rest and 1 open; at rest as much of a tab as something goes on (`busy`), and of a call's bar as it is `live`; a spring may
 *  take it past either. */
export const bodyAt = (
  open: number,
  { count, middle, first, notch = null }: Full,
  {
    live = 0,
    busy = 0,
    edge = 'right',
  }: { readonly live?: number; readonly busy?: number; readonly edge?: Edge } = {},
) => {
  const rests = restsOf(edge, notch)
  const own = ownOf(count, first)
  const whole =
    notch === null
      ? { deep: DEPTH, long: own }
      : { deep: notch.deep + DEPTH, long: Math.max(own, notch.long + ROUND_NOTCH) }
  const rest = between(between(rests.idle, rests.busy, busy), rests.bar, live)
  const { deep, long } = between(rest, whole, open)
  return { middle, length: long, depth: Math.max(0, deep) }
}

/** Where what goes on is said at rest: how it stands, and in a word how much; one under the other or side by side, or on both sides of a notch. */
export const digestAt = (edge: Edge, middle: number, notch: Notch | null) => {
  if (notch === null) {
    const across = BUSY[isUpright(edge) ? 'upright' : 'flat'].deep / 2
    return [{ across, along: middle }] as const
  }
  const [across, off] = [notch.deep / 2, notch.long / 2 + WING.middle]
  return [
    { across, along: middle - off },
    { across, along: middle + off },
  ] as const
}

/** The middle of the bar that a call is at rest. */
export const LIVE_ACROSS = DEPTH_LIVE / 2

/** What stands beside the shelf, a card or the open chat: how deep and how long it is, its tip with it, and where its middle is. */
export interface Pane {
  readonly middle: number
  /** Where its tip is, inward from the edge. */
  readonly from: number
  readonly deep: number
  readonly long: number
}

/** As small as it is where it comes out of the shelf, and where it goes back into it. */
export const SEED = { deep: TIP + 44, long: 78 } as const

/** An open chat of that size beside the shelf. */
export const chatPane = (edge: Edge, size: { readonly width: number; readonly height: number }) =>
  isUpright(edge)
    ? { deep: size.width + TIP, long: size.height }
    : { deep: size.height + TIP, long: size.width }

/** Where that pane is in the room, without its tip. */
export function paneBox(edge: Edge, { middle, from, deep, long }: Pane, room: Room): Part {
  const near = placed[edge](from + TIP, middle - long / 2, room.deep)
  const far = placed[edge](from + deep, middle + long / 2, room.deep)
  return {
    x: Math.min(near.x, far.x),
    y: Math.min(near.y, far.y),
    width: Math.abs(near.x - far.x),
    height: Math.abs(near.y - far.y),
  }
}

/** A part of the page. */
export interface Part {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** What is drawn of the shelf, in its room: the body, and, where a pane stands beside it, the gap a hand crosses to that, and the pane. */
export function partsOf(
  edge: Edge,
  {
    stage,
    pane,
    live,
    busy = false,
  }: {
    readonly stage: Stage
    readonly pane: Pane | null
    readonly live: boolean
    readonly busy?: boolean
  },
  full: Full,
  room: Room,
): readonly Part[] {
  const part = (from: number, deep: number, middle: number, long: number): Part => {
    const [near, far] = [
      placed[edge](from, Math.max(0, middle - long / 2), room.deep),
      placed[edge](from + deep, Math.min(room.long, middle + long / 2), room.deep),
    ]
    return {
      x: Math.min(near.x, far.x),
      y: Math.min(near.y, far.y),
      width: Math.abs(near.x - far.x),
      height: Math.abs(near.y - far.y),
    }
  }
  const body = bodyAt(stage === 'rest' ? 0 : 1, full, {
    live: live ? 1 : 0,
    busy: busy ? 1 : 0,
    edge,
  })
  const own = part(0, Math.max(body.depth, HIT, full.notch?.deep ?? 0), body.middle, body.length)
  if (pane === null) return [own]
  return [
    own,
    part(pane.from - BESIDE, BESIDE + TIP, pane.middle, Math.min(pane.long, CARD.asks)),
    paneBox(edge, pane, room),
  ]
}

/** The middle of the mark `at`, along the edge and inward from it. */
export const markAt = (open: number, at: number, { count, middle, first = 0, notch }: Full) => ({
  // At rest none of them is seen, and they stand close together in the middle, where they come from.
  along: mix(
    middle + (at - (count - 1) / 2) * PITCH_REST,
    middle +
      (at - (count - 1) / 2) * PITCH +
      (first > 0 ? (at < first ? -APART / 2 : APART / 2) : 0),
    open,
  ),
  across: (notch?.deep ?? 0) + mix(ACROSS_REST, ACROSS, open),
})
