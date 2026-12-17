/**
 * What an open session remembers of its chains' steps: which long code bodies the person asked
 * to see whole, kept per body, so a chain folded and unfolded again shows them as left.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

import { LruMap } from '../../lib/lru.ts'

export interface ActivityControl {
  readonly expanded: (key: string) => boolean
  readonly expand: (key: string) => void
}

const ActivityContext = createContext<ActivityControl | null>(null)

export const ActivityProvider = ActivityContext.Provider

/** Remembers expanded tool bodies per session across switches in a bounded LRU. */
const expandedBySession = new LruMap<string, Set<string>>(30)

/** The session's memory of bodies shown whole; null outside a session's transcript. */
function useActivity(): ActivityControl | null {
  return useContext(ActivityContext)
}

/** The transcript's side: one memory for the session's chains, preserved across switches. */
export function useActivityHost(session?: string): ActivityControl {
  const local = useRef(new Set<string>())
  return useMemo<ActivityControl>(() => {
    const bag = () => {
      if (!session) return local.current
      let set = expandedBySession.get(session)
      if (!set) {
        set = new Set<string>()
        expandedBySession.set(session, set)
      }
      return set
    }
    return {
      expanded: (key) => bag().has(key),
      expand: (key) => {
        bag().add(key)
      },
    }
  }, [session])
}

/** Whether a long body shows whole, remembered for the session when inside one. */
export function useShowAll(key: string): readonly [boolean, () => void] {
  const activity = useActivity()
  const [all, setAll] = useState(() => activity?.expanded(key) ?? false)
  const show = useCallback(() => {
    activity?.expand(key)
    setAll(true)
  }, [activity, key])
  return [all, show] as const
}
