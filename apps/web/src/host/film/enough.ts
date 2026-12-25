/**
 * When a player has enough of a film for now (TERM-174). One engine takes all it is given, tens of
 * megabytes ahead of what is watched, so the film holds back by a rule of its own: how much was given
 * since the last jump, less what was played of it, at the film's mean rate. The player's word of what
 * it has only lets go again, since one engine goes on naming what it dropped and another is late to
 * name what it has.
 */
import type { Playing } from '@localix-code/ui'

import { MOST } from './shelf.ts'

/** What was given without a gap since the player came to a place. */
export interface Run {
  readonly start: number
  readonly front: number
  /** Where the player was then, seconds. */
  readonly at: number
}

/** What of the way from the player's place to a run it must say it has, for that to count. */
const MOSTLY = 0.8

/** `run` with what the player had before it: one that asks far on from where it is, and says it has
 *  what lies between, is ahead by as much already. */
export function withHeld(run: Run, now: Playing, size: number): Run {
  if (now.of <= 0) return run
  const rate = size / now.of
  const place = now.at * rate
  const between = run.start - place
  const has = between > 0 && now.ahead * rate >= between * MOSTLY
  return has ? { start: place, front: run.front, at: now.at } : run
}

/** Seconds ahead, and the least bytes that are as many: once played, and before Play. */
const PLAYED = { seconds: 30, bytes: 8_000_000 }
const RESTS = { seconds: 8, bytes: 2_000_000 }
/** Given again once so much of that is left. */
const AGAIN = 0.8
/** The most ahead: half of what is kept, so that as much of what was played stays. */
const AHEAD = MOST / 2
/** How long a player takes to name what it was just given, ms. */
const SETTLES_MS = 1_000

/** How many bytes ahead are enough for the player as it stands, in a file of `size`. */
const goalOf = (now: Playing, rate: number): number => {
  const { seconds, bytes } = now.played ? PLAYED : RESTS
  return Math.min(AHEAD, Math.max(seconds * rate, bytes))
}

/** Whether to hold back: `held` says whether it was so already. */
export function enough(run: Run, now: Playing, size: number, held: boolean): boolean {
  if (now.waits || now.of <= 0) return false
  const rate = size / now.of
  const lead = run.front - run.start - Math.max(0, now.at - run.at) * rate
  return lead >= goalOf(now, rate) * (held ? AGAIN : 1)
}

/** Whether a player held back for `ms` says it has far less than it was given: this part of the film
 *  is heavier than the rest. */
export function thin(now: Playing, size: number, ms: number): boolean {
  if (ms < SETTLES_MS || !now.played || now.of <= 0) return false
  const rate = size / now.of
  // What is left of the film may be less than any goal.
  if (now.of - now.at - now.ahead < 1) return false
  return now.ahead < goalOf(now, rate) / rate / 3
}
