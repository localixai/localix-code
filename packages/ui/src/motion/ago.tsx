/**
 * How long ago a moment was, in words that go on by themselves ("5 min ago", `ago`), drawn alone:
 * what holds them is not drawn again as they change. However many are on the screen, one timer waits
 * for the next moment the words of one of them change (LS-EVT-1), and none while there are none.
 */
import { useCallback, useSyncExternalStore } from 'react'

import { ago } from '../home/app-updates.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** The next moment the words `ago` says of `at` change: they go by the minute for an hour, by the
 *  hour for two days, then by the day. */
export function nextAgo(at: number, now: number): number {
  const past = Math.max(0, now - at)
  const step = past < HOUR ? MINUTE : past < 2 * DAY ? HOUR : DAY
  return at + (Math.floor(past / step) + 1) * step
}

/** The words on the screen: what looks at each again, and the moment it tells of. */
const shown = new Map<() => void, number>()
let timer: ReturnType<typeof setTimeout> | undefined
/** When the timer is due. */
let due = Infinity

function wait(until: number): void {
  clearTimeout(timer)
  due = until
  if (due === Infinity) return
  // A moment set by a clock ahead of this one may be further off than a timer can wait.
  timer = setTimeout(turn, Math.min(due - Date.now(), DAY))
}

/** Every one looks at its words again: only one whose words changed is drawn. */
function turn(): void {
  for (const look of shown.keys()) look()
  const now = Date.now()
  wait(Math.min(...[...shown.values()].map((at) => nextAgo(at, now))))
}

function follow(at: number, look: () => void): () => void {
  shown.set(look, at)
  const next = nextAgo(at, Date.now())
  if (next < due) wait(next)
  return () => {
    shown.delete(look)
    if (shown.size === 0) wait(Infinity)
  }
}

export function Ago({ at }: { readonly at: number }) {
  const words = () => ago(at, Date.now())
  const subscribe = useCallback((look: () => void) => follow(at, look), [at])
  return useSyncExternalStore(subscribe, words, words)
}
