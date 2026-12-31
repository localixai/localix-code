/**
 * When a toast leaves: once after its time, counted again for a new toast, and for one that is
 * scrolled, which is being read; a serious failure has no time and waits to be closed. While it is
 * held (pointed at or focused) its time stops, and when it is let go one timer is armed again for
 * what was left. One armed timer for one known moment, never a period (LS-EVT-1). The clock comes
 * in, so the time is a test's to move.
 */
import { useCallback, useEffect, useEffectEvent, useRef } from 'react'

/** How long a toast stays, by what it says. */
export const LEAVE_MS = {
  /** Something done ("Copied"): a glance. */
  done: 2_400,
  /** A calm failure: long enough to read a sentence. */
  read: 6_000,
} as const

export interface Clock {
  readonly now: () => number
  /** Runs `run` once after `ms`; returns how to call it off. */
  readonly arm: (ms: number, run: () => void) => () => void
}

const PAGE_CLOCK: Clock = {
  now: () => Date.now(),
  arm: (ms, run) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

/** The time of one toast at a time: `set` each time the toast, its time or its hold changes, `again` for all of it anew. */
export function leaveClock(clock: Clock = PAGE_CLOCK) {
  let key: unknown
  let whole = 0
  let left = 0
  let cancel: (() => void) | null = null
  let armed = 0
  let go: (() => void) | null = null
  const stop = () => {
    if (cancel === null) return
    cancel()
    cancel = null
    left = Math.max(0, left - (clock.now() - armed))
  }
  const arm = () => {
    armed = clock.now()
    cancel = clock.arm(left, () => {
      cancel = null
      go?.()
    })
  }
  return {
    set(next: unknown, ms: number | undefined, held: boolean, leave: () => void): void {
      stop()
      go = leave
      if (next !== key || ms !== whole) {
        key = next
        whole = ms ?? 0
        left = whole
      }
      if (next !== undefined && ms !== undefined && !held) arm()
    },
    again(): void {
      const runs = cancel !== null
      stop()
      left = whole
      if (runs) arm()
    },
    stop,
  }
}

/** Calls `leave` once the toast `key`'s time `ms` ran out, paused while `held`; what it returns begins that time anew. */
export function useLeaveAfter(
  key: unknown,
  ms: number | undefined,
  leave: () => void,
  held: boolean,
): () => void {
  const go = useEffectEvent(leave)
  const time = useRef(leaveClock())
  useEffect(() => {
    const clock = time.current
    clock.set(key, ms, held, go)
    return () => clock.stop()
  }, [key, ms, held])
  return useCallback(() => time.current.again(), [])
}
