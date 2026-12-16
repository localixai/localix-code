/**
 * Whether a flow on the screen takes the account's join requests itself (Add Another Computer
 * lets the new computer in by its code inside its own steps): while one does, the dialog that
 * asks over the screen for every request (`JoinAsks`) stays quiet, so one thing asks at a time.
 * And the requests a person put away without answering (Escape, the dialog's close): each stays
 * waiting on its machine and in the Event Center, whose row shows its question again
 * (`reviewJoins`); putting a question away is never a refusal.
 */
import { useEffect, useSyncExternalStore } from 'react'

let holders = 0
const heard = new Set<() => void>()
const tell = () => {
  for (const listener of heard) listener()
}

const subscribe = (listener: () => void) => {
  heard.add(listener)
  return () => {
    heard.delete(listener)
  }
}
const held = () => holders > 0

/** Takes the join requests while `on`. */
export function useHoldJoins(on: boolean): void {
  useEffect(() => {
    if (!on) return undefined
    holders += 1
    tell()
    return () => {
      holders -= 1
      tell()
    }
  }, [on])
}

/** Whether a flow takes the join requests now. */
export const useJoinsHeld = (): boolean => useSyncExternalStore(subscribe, held, held)

let away: ReadonlySet<string> = new Set()
const awayNow = () => away

/** Puts the question of the request `key` away, unanswered. */
export function putJoinAway(key: string): void {
  away = new Set([...away, key])
  tell()
}

/** Shows every question put away again. */
export function reviewJoins(): void {
  if (away.size === 0) return
  away = new Set()
  tell()
}

/** The questions put away now. */
export const useJoinsAway = (): ReadonlySet<string> =>
  useSyncExternalStore(subscribe, awayNow, awayNow)
