/**
 * Which of the window's pages an agent is working in now, and the person's way to stop it
 * (TERM-136): the host marks a page while its agent's hands act there, and gives how a stop ends
 * what they wait on; the ui reads both for the page's tab (a quiet mark while it works) and its
 * stop button. A person's own act takes precedence: a stop ends the agent's call at once, and the
 * agent is told the person stopped it. One store per window's page, as the pages' titles are.
 */
import { useSyncExternalStore } from 'react'

/** How many of an agent's calls run in each page, by id. */
let working: ReadonlyMap<string, number> = new Map()
const heard = new Set<() => void>()
let stopper: ((id: string) => void) | null = null

function change(id: string, by: number): void {
  const next = new Map(working)
  const now = (next.get(id) ?? 0) + by
  if (now > 0) next.set(id, now)
  else next.delete(id)
  working = next
  for (const listener of heard) listener()
}

/** The host marks page `id` while an agent's call acts in it; the returned call ends the mark. */
export function pageWorkBegins(id: string): () => void {
  change(id, 1)
  let ended = false
  return () => {
    if (ended) return
    ended = true
    change(id, -1)
  }
}

/** The host's way to stop what an agent does in a page. The returned call lets go of it as the
 *  host's window ends, only while it is still the one set (a later window's stays). */
export function setPageWorkStop(stop: (id: string) => void): () => void {
  stopper = stop
  return () => {
    if (stopper === stop) stopper = null
  }
}

/** The person stops the agent's work in page `id`. */
export function stopPageWork(id: string): void {
  stopper?.(id)
}

const subscribe = (listener: () => void) => {
  heard.add(listener)
  return () => void heard.delete(listener)
}

/** Whether an agent is working in page `id` now. */
export const usePageWorking = (id: string): boolean =>
  useSyncExternalStore(subscribe, () => working.has(id))
