/**
 * The outlines of the shelf and of its card (`shelf.tsx`), as paths. Both are told in the shelf's own measures, which know no edge: `across`, inward from the
 * edge of the screen, and `along` it. One transform then lays them on whichever edge it is. Every bend begins and ends gently, as those of the system's own corners
 * do, and a body too shallow for its bends has them smaller by as much, so that it can grow out of the edge with no step. Pure.
 */
import type { Edge } from '../lib/screen-edge.ts'

export interface Body {
  /** Where along the edge its middle is, and how long it is with its shoulders. */
  readonly middle: number
  readonly length: number
  readonly depth: number
}

/** The shoulders it flows out of the edge by, and its own corners. */
const SHOULDER = 30
const CORNER = 26
/** How far along a bend its handles are: 0.55 is a circle's, more begins and ends it later and softer. */
const SOFT = 0.64
/** The share of its bends' length that even a sliver keeps. */
const LEAST = 0.42

const n = (value: number): string => String(Math.round(value * 100) / 100)
const at = (across: number, along: number): string => `${n(across)} ${n(along)}`

export function bodyPath({ middle, length, depth }: Body): string {
  const all = SHOULDER + CORNER
  const fits = Math.min(1, depth / all)
  const [s, c] = [SHOULDER * fits, CORNER * fits]
  // Shallow, it keeps long bends along the edge, and is a swelling of it rather than a small box on it.
  const runs = Math.min(1, Math.max(fits, LEAST), length / (2 * all))
  const [u, v] = [SHOULDER * runs, CORNER * runs]
  const [from, to] = [middle - length / 2, middle + length / 2]
  const [is, ic, iu, iv] = [s, c, u, v].map((bend) => bend * SOFT) as [
    number,
    number,
    number,
    number,
  ]
  return [
    `M${at(0, from)}`,
    `C${at(0, from + iu)} ${at(s - is, from + u)} ${at(s, from + u)}`,
    `L${at(depth - c, from + u)}`,
    `C${at(depth - c + ic, from + u)} ${at(depth, from + u + v - iv)} ${at(depth, from + u + v)}`,
    `L${at(depth, to - u - v)}`,
    `C${at(depth, to - u - v + iv)} ${at(depth - c + ic, to - u)} ${at(depth - c, to - u)}`,
    `L${at(s, to - u)}`,
    `C${at(s - is, to - u)} ${at(0, to - iu)} ${at(0, to)}`,
    'Z',
  ].join('')
}

export interface Card {
  /** Where along the edge it points, and where its own middle is. */
  readonly points: number
  readonly middle: number
  /** How far from the edge its tip is, how deep it is past that, and how long. */
  readonly from: number
  readonly deep: number
  readonly long: number
}

const ROUNDEST = 20
/** Its tip: how far it reaches out, and half of how wide it is at its foot. */
export const TIP = 13
const FOOT = 17

/** A card with a tip that grows out of its side as the shelf does out of the screen's. */
export function cardPath({ points: wanted, middle, from, deep, long }: Card): string {
  const [near, far] = [from + TIP, from + deep]
  const [top, foot] = [middle - long / 2, middle + long / 2]
  // A low one has smaller corners, so that its tip has room between them.
  const round = Math.max(4, Math.min(ROUNDEST, long / 2 - FOOT))
  const most = foot - round - FOOT
  const points = Math.max(Math.min(wanted, most), Math.min(top + round + FOOT, most))
  const i = round * (1 - SOFT)
  return [
    `M${at(from, points)}`,
    `C${at(from + TIP * 0.6, points + FOOT * 0.3)} ${at(near, points + FOOT * 0.5)} ${at(near, points + FOOT)}`,
    `L${at(near, foot - round)}`,
    `C${at(near, foot - i)} ${at(near + i, foot)} ${at(near + round, foot)}`,
    `L${at(far - round, foot)}`,
    `C${at(far - i, foot)} ${at(far, foot - i)} ${at(far, foot - round)}`,
    `L${at(far, top + round)}`,
    `C${at(far, top + i)} ${at(far - i, top)} ${at(far - round, top)}`,
    `L${at(near + round, top)}`,
    `C${at(near + i, top)} ${at(near, top + i)} ${at(near, top + round)}`,
    `L${at(near, points - FOOT)}`,
    `C${at(near, points - FOOT * 0.5)} ${at(from + TIP * 0.6, points - FOOT * 0.3)} ${at(from, points)}`,
    'Z',
  ].join('')
}

/** The card stands by what it points at, but never so far along that its tip would be on a corner of it, nor past the room. */
export const cardMiddle = (points: number, long: number, room: number): number => {
  const least = long / 2
  const within = Math.min(Math.max(points, least), Math.max(least, room - long / 2))
  const reach = Math.max(0, long / 2 - ROUNDEST - FOOT)
  return Math.min(Math.max(within, points - reach), points + reach)
}

/** Between an open chat and the ends of its room. */
export const CHAT_AIR = 12

/** Where an open chat stands by its mark: level with that, or, as it grows, by its `foot`, where the person writes, for as long as its tip is not on a
 *  corner of it. It is in the room before all else, by its beginning where it is too long for that. */
export const chatMiddle = (
  points: number,
  {
    long,
    room,
    foot,
  }: { readonly long: number; readonly room: number; readonly foot: number | null },
): number => {
  const reach = Math.max(0, long / 2 - Math.min(ROUNDEST, long / 2 - FOOT) - FOOT)
  const wanted = foot === null ? points : foot - long / 2
  const near = Math.min(Math.max(wanted, points - reach), points + reach)
  return Math.max(Math.min(near, room - long / 2 - CHAT_AIR), long / 2 + CHAT_AIR)
}

/** The transform that lays what is told so on an edge of a room so deep. */
export const LAID: { readonly [E in Edge]: (deep: number) => string } = {
  left: () => 'matrix(1 0 0 1 0 0)',
  right: (deep) => `matrix(-1 0 0 1 ${deep} 0)`,
  top: () => 'matrix(0 1 1 0 0 0)',
  bottom: (deep) => `matrix(0 -1 1 0 0 ${deep})`,
}

export interface Point {
  readonly x: number
  readonly y: number
}

/** A point told so, in the room itself. */
export const placed: {
  readonly [E in Edge]: (across: number, along: number, deep: number) => Point
} = {
  left: (x, y) => ({ x, y }),
  right: (across, y, deep) => ({ x: deep - across, y }),
  top: (y, x) => ({ x, y }),
  bottom: (across, x, deep) => ({ x, y: deep - across }),
}
