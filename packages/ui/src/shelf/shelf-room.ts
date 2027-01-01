/** Where everything of the shelf stands, at rest and open: one table for its outline, its marks and the card. In the shelf's own measures (`shelf-shape.ts`). Pure. */
import type { Edge } from './shelf-item.ts'
import { TIP } from './shelf-shape.ts'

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

/** The card, from the edge; upright it lies beside the shelf, else under it. */
export const CARD = { from: DEPTH + 7, wide: 300, high: 84 } as const
/** Round all of it, for what a spring runs past its end and the shadow. */
const AIR = 24

const mix = (from: number, to: number, share: number): number => from + (to - from) * share

export const isUpright = (edge: Edge): boolean => edge === 'left' || edge === 'right'

/** The card's measures on that edge, its tip with them. */
export const cardOf = (edge: Edge): { readonly deep: number; readonly long: number } =>
  isUpright(edge)
    ? { deep: CARD.wide, long: CARD.high }
    : { deep: CARD.high + TIP, long: CARD.wide }

/** How long and how deep the window is that all of it has room in: it never changes as the shelf opens. */
export function roomOf(
  edge: Edge,
  count: number,
): { readonly deep: number; readonly long: number } {
  const { deep, long } = cardOf(edge)
  const own = 2 * END + count * PITCH
  return { deep: CARD.from + deep + AIR, long: Math.max(own, long) + 2 * AIR }
}

/** The body as it is `open`, 0 at rest and 1 open; a spring may take it past either. */
export const bodyAt = (open: number, count: number, room: number) => ({
  middle: room / 2,
  length: mix(2 * END_REST + (count - 1) * PITCH_REST, 2 * END + count * PITCH, open),
  depth: Math.max(0, mix(DEPTH_REST, DEPTH, open)),
})

/** The middle of the mark `at`, along the edge and inward from it. */
export const markAt = (open: number, at: number, count: number, room: number) => ({
  // At rest the sessions alone are seen, and stand in the middle.
  along: mix(
    room / 2 + (at - (count - 2) / 2) * PITCH_REST,
    room / 2 + (at - (count - 1) / 2) * PITCH,
    open,
  ),
  across: mix(ACROSS_REST, ACROSS, open),
})
