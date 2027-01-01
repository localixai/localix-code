/** Where everything of the shelf stands, at rest and open: one table for its outline, its marks and the card. In the shelf's own measures (`shelf-shape.ts`). Pure. */
import type { Edge } from '../lib/screen-edge.ts'
import type { Stage } from './shelf-item.ts'
import { MOST } from './shelf-item.ts'
import { placed, TIP } from './shelf-shape.ts'

/** From one mark to the next. `count` below is of them all, the way to the chat with them. */
const PITCH = 52
const PITCH_REST = 14
/** From an end of the body to the first of them, the shoulder with it. */
const END = 46
const END_REST = 26

const DEPTH = 62
const DEPTH_REST = 9
/** The marks stand a little nearer to the edge than to the body's own side, as their weight is seen. */
const ACROSS = 30
const ACROSS_REST = 4.5

const mix = (from: number, to: number, share: number): number => from + (to - from) * share

/** The card, from the edge; upright it lies beside the shelf, else under it. */
export const CARD = { from: DEPTH + 7, wide: 300, high: 94, asks: 132 } as const
/** Round all of it, for what a spring runs past its end and the shadow. */
const AIR = 24

const isUpright = (edge: Edge): boolean => edge === 'left' || edge === 'right'

/** The card's measures on that edge, its tip with them; `asks`: how much of it is one with answers under its words, 0 to 1. */
export const cardOf = (edge: Edge, asks = 1): { readonly deep: number; readonly long: number } => {
  const high = mix(CARD.high, CARD.asks, asks)
  return isUpright(edge) ? { deep: CARD.wide, long: high } : { deep: high + TIP, long: CARD.wide }
}

const ownOf = (count: number): number => 2 * END + count * PITCH

/** How long and how deep the window is that all of it has room in, with as many marks as there can be. A window is moved a moment before or
 *  after its page is drawn, so this one never changes: not as the shelf opens, nor as a session comes. */
export function roomOf(edge: Edge): Room {
  const { deep, long } = cardOf(edge)
  return { deep: CARD.from + deep + AIR, long: Math.max(ownOf(MOST + 1), long) + 2 * AIR }
}

/** So much of the room, about its middle, is ever drawn in with that many marks: the body, and the card at its last one. */
export const spanOf = (edge: Edge, count: number): number =>
  Math.max(ownOf(count), (count - 1) * PITCH + cardOf(edge).long)

/** The room as the page lays it out. */
export const sizeOf = (
  edge: Edge,
  { deep, long }: { readonly deep: number; readonly long: number },
): { readonly width: number; readonly height: number } =>
  isUpright(edge) ? { width: deep, height: long } : { width: long, height: deep }

/** How long and how deep the place is that the shelf stands in. */
export interface Room {
  readonly deep: number
  readonly long: number
}

/** All there is on it: how many marks, how many of them are told at rest, and where along the edge its middle is. */
export interface Full {
  readonly count: number
  readonly specks: number
  readonly middle: number
}

/** The body as it is `open`, 0 at rest and 1 open; a spring may take it past either. */
export const bodyAt = (open: number, { count, specks, middle }: Full) => ({
  middle,
  length: mix(2 * END_REST + specks * PITCH_REST, 2 * END + count * PITCH, open),
  depth: Math.max(0, mix(DEPTH_REST, DEPTH, open)),
})

/** What stands beside the shelf, a card or the open chat: how deep and how long it is, its tip with it, and where its middle is. */
export interface Pane {
  readonly middle: number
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
export function paneBox(edge: Edge, { middle, deep, long }: Pane, room: Room): Part {
  const near = placed[edge](CARD.from + TIP, middle - long / 2, room.deep)
  const far = placed[edge](CARD.from + deep, middle + long / 2, room.deep)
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
  { stage, pane }: { readonly stage: Stage; readonly pane: Pane | null },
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
  const body = bodyAt(stage === 'rest' ? 0 : 1, full)
  const own = part(0, body.depth, body.middle, body.length)
  if (pane === null) return [own]
  return [
    own,
    part(DEPTH, CARD.from + TIP - DEPTH, pane.middle, Math.min(pane.long, CARD.asks)),
    paneBox(edge, pane, room),
  ]
}

/** The middle of the mark `at`, along the edge and inward from it. */
export const markAt = (open: number, at: number, { count, specks, middle }: Full) => ({
  // At rest only those with a speck are seen, and stand in the middle.
  along: mix(
    middle + (at - (specks - 1) / 2) * PITCH_REST,
    middle + (at - (count - 1) / 2) * PITCH,
    open,
  ),
  across: mix(ACROSS_REST, ACROSS, open),
})
