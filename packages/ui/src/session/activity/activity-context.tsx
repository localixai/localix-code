/**
 * What an open session remembers of its chains' steps: which long code bodies the person asked
 * to see whole, kept per body, so a chain folded and unfolded again shows them as left.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

export interface ActivityControl {
  readonly expanded: (key: string) => boolean
  readonly expand: (key: string) => void
}

const ActivityContext = createContext<ActivityControl | null>(null)

export const ActivityProvider = ActivityContext.Provider

/** The session's memory of bodies shown whole; null outside a session's transcript. */
function useActivity(): ActivityControl | null {
  return useContext(ActivityContext)
}

/** The transcript's side: one memory for the session's chains. */
export function useActivityHost(): ActivityControl {
  const whole = useRef(new Set<string>())
  return useMemo<ActivityControl>(
    () => ({
      expanded: (key) => whole.current.has(key),
      expand: (key) => {
        whole.current.add(key)
      },
    }),
    [],
  )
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
