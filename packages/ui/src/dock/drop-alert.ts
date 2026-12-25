/**
 * A drop that lasts, said over the composer. A short one says nothing (TERM-161): the client mends
 * it before anyone would act on the words. After ten seconds in view a chat that still looks at work
 * misleads, so one line names the computer. Time out of sight does not count: a page just come back
 * to is connected again before it is read.
 */
import type { ViewState } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import type { Alert } from './alert.ts'

/** How long in view before a drop is said. */
export const DROP_SAID_MS = 10_000

/** Whether `down` has lasted, the page in view all the while. */
function useLasting(down: boolean): boolean {
  const [lasts, setLasts] = useState(false)
  useEffect(() => {
    if (!down) return undefined
    let due: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      clearTimeout(due)
      due = undefined
      if (document.visibilityState !== 'hidden')
        due = setTimeout(() => setLasts(true), DROP_SAID_MS)
    }
    wait()
    document.addEventListener('visibilitychange', wait)
    return () => {
      clearTimeout(due)
      document.removeEventListener('visibilitychange', wait)
      setLasts(false)
    }
  }, [down])
  return down && lasts
}

export function useDropAlert(state: Pick<ViewState, 'connection' | 'system'>): Alert | null {
  const host = useHost()
  const lasts = useLasting(state.connection.mending === true)
  if (!lasts) return null
  return {
    tone: 'warning',
    icon: 'warn',
    text: `No connection to ${state.system?.name ?? 'the computer'}`,
    aside: 'connecting again',
    action: { label: 'Try Again', run: () => host.post({ type: 'daemon', action: 'retry' }) },
    hide: null,
  }
}
