/**
 * Whether a flow on the screen takes the account's join requests itself (Add Another Computer
 * lets the new computer in by its code inside its own steps): while one does, the dialog that
 * asks over the screen for every request (`JoinAsks`) stays quiet, so one thing asks at a time.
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
