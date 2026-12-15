/**
 * The sessions the person opened here (TERM-135): a session localixd found in an agent's own list
 * (started in a terminal, another app) stays under Other Sessions until the person opens it here;
 * from then on it is one of theirs, its origin never rewritten. Kept in this browser's storage,
 * the newest 500, so every window and every visit agree; a storage that refuses keeps it for the
 * visit.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'localix.sessions.here'
const MOST = 500

function read(): readonly string[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

let order: readonly string[] = read()
let here: ReadonlySet<string> = new Set(order)
const heard = new Set<() => void>()

/** Session `id` is one the person opened here, the newest last. */
export function openedHere(id: string): void {
  if (here.has(id)) return
  order = [...order, id].slice(-MOST)
  here = new Set(order)
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(order))
  } catch {
    // Kept for this visit only: the list still shows it among the person's own.
  }
  for (const listener of heard) listener()
}

const subscribe = (listener: () => void) => {
  heard.add(listener)
  return () => void heard.delete(listener)
}

/** The sessions opened here, as a set that is new on each change. */
export const useOpenedHere = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => here)
