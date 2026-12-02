/**
 * The activity of an open session: which chain's steps the Activity panel shows (one at a time,
 * opened from its line, focus going back to that line on close), and which long code bodies the
 * person asked to see whole, kept per body so a panel opened again shows them as left.
 */
import type { ItemId } from '@localix-code/contracts'
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

export interface ActivityControl {
  /** Opens the panel on a chain; `from` takes the focus back when it closes. */
  readonly open: (chain: ItemId, from: HTMLElement) => void
  readonly expanded: (key: string) => boolean
  readonly expand: (key: string) => void
}

const ActivityContext = createContext<ActivityControl | null>(null)

export const ActivityProvider = ActivityContext.Provider

/** The panel's control, for a chain's line; null outside a session's transcript. */
export function useActivity(): ActivityControl | null {
  return useContext(ActivityContext)
}

/** The transcript's side: the chain shown, the control lines use, and closing. */
export function useActivityHost() {
  const [shown, setShown] = useState<ItemId | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const whole = useRef(new Set<string>())
  const open = useCallback((chain: ItemId, from: HTMLElement) => {
    opener.current = from
    setShown(chain)
  }, [])
  const close = useCallback(() => {
    setShown(null)
    const line = opener.current
    if (line?.isConnected) line.focus({ preventScroll: true })
  }, [])
  const control = useMemo<ActivityControl>(
    () => ({
      open,
      expanded: (key) => whole.current.has(key),
      expand: (key) => {
        whole.current.add(key)
      },
    }),
    [open],
  )
  return { shown, control, close }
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
