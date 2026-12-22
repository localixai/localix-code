/**
 * How a picture shown large moves under a hand, with no page in it. A place is told from the
 * window's middle, where the picture rests at scale 1, fitted whole. One finger on a fitted
 * picture carries it any way, smaller and its ground fainter the further it goes, and letting go
 * far enough out, or on a flick, shuts it; one brought closer is moved within its edges, with a
 * rubber band past them; two fingers bring it closer around the point between them.
 * `controls/picture-hands.ts` plays these; `tests/picture-moves.test.ts` holds them.
 */
import { FLICK } from './fling.ts'

export interface Point {
  readonly x: number
  readonly y: number
}
export interface Size {
  readonly width: number
  readonly height: number
}
/** Where the picture's middle is, and how large it is against its fitted size. */
export interface Held extends Point {
  readonly scale: number
}

/** Movement under this is a tap's wobble. */
export const TAP_PX = 8
/** How far out a carried picture is let go to shut. */
export const LEAVE_PX = 88
/** Pinched under this share of its fitted size, a picture let go shuts. */
export const PINCHED_SHUT = 0.8
/** The closest any picture comes, and the least a double tap brings it. */
const MOST = 4
const CLOSER = 2.5
const LEAST = 0.3

export const length = (by: Point): number => Math.hypot(by.x, by.y)

/** The whole picture in `room`, never larger than it is. */
export function fitted(natural: Size, room: Size): Size {
  const share = Math.min(1, room.width / natural.width, room.height / natural.height)
  return { width: natural.width * share, height: natural.height * share }
}

/** The closest the picture comes: each of its own points twice over, and never under four times. */
export const mostScale = (natural: Size, shown: Size): number =>
  Math.max(MOST, (natural.width / shown.width) * 2)

/** What a double tap brings it to: filling the room both ways, where that is close enough. */
export const closerScale = (shown: Size, room: Size, most: number): number =>
  Math.min(most, Math.max(CLOSER, room.width / shown.width, room.height / shown.height))

/** How far from the middle the picture may rest at `scale` with no bare ground at an edge. */
export const freedom = (scale: number, shown: Size, room: Size): Point => ({
  x: Math.max(0, (shown.width * scale - room.width) / 2),
  y: Math.max(0, (shown.height * scale - room.height) / 2),
})

export const within = (at: number, limit: number): number => Math.min(limit, Math.max(-limit, at))

/** One step `by` from `at`: whole inside `limit`, less and less the further past it, whole back. */
export function step(at: number, by: number, limit: number, size: number): number {
  const over = Math.abs(at + by) - limit
  if (over <= 0 || Math.abs(at + by) < Math.abs(at)) return at + by
  return at + by * 0.55 * Math.max(0, 1 - over / (size * 0.2))
}

/** The picture `ratio` times larger, the point of it under `around` staying there. */
export const zoomed = (held: Held, around: Point, ratio: number): Held => ({
  x: around.x - (around.x - held.x) * ratio,
  y: around.y - (around.y - held.y) * ratio,
  scale: held.scale * ratio,
})

/** A pinch's ratio as the picture takes it: stiff past its closest, stopped far under its fit. */
export function pinched(scale: number, ratio: number, most: number): number {
  if (ratio < 1 && scale * ratio < LEAST) return Math.min(1, LEAST / scale)
  return scale >= most && ratio > 1 ? 1 + (ratio - 1) * 0.25 : ratio
}

/** A picture carried `far`: its size and its ground's strength, both whole where it started. */
export function carried(
  far: number,
  room: Size,
): { readonly scale: number; readonly veil: number } {
  const share = Math.min(1, far / (Math.min(room.width, room.height) * 0.9))
  return { scale: 1 - 0.4 * share, veil: 1 - share }
}

/** Whether a picture carried `by` and let go at `speed` shuts: out far enough or flung out, any
 *  way; one flung back toward its place stays. */
export function leaves(by: Point, speed: Point): boolean {
  const far = length(by)
  if (far === 0) return false
  const outward = (speed.x * by.x + speed.y * by.y) / far
  if (outward <= -FLICK) return false
  return far >= LEAVE_PX || outward >= FLICK
}

/** The picture as its small one in the page shows it: over it, `cut` from its sides (shares). */
export interface Home extends Held {
  readonly cut: Point
}

/** Where the picture goes to lie on its small one, or null while that is out of the window. */
export function homeOf(small: Size & Point, shown: Size, room: Size): Home | null {
  const seen =
    small.width > 0 &&
    small.x < room.width &&
    small.y < room.height &&
    small.x + small.width > 0 &&
    small.y + small.height > 0
  if (!seen) return null
  const scale = Math.max(small.width / shown.width, small.height / shown.height)
  const cut = (part: number, whole: number) => Math.max(0, (1 - part / (whole * scale)) / 2)
  return {
    x: small.x + small.width / 2 - room.width / 2,
    y: small.y + small.height / 2 - room.height / 2,
    scale,
    cut: { x: cut(small.width, shown.width), y: cut(small.height, shown.height) },
  }
}
