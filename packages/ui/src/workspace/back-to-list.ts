/**
 * From an open chat the system's Back leads to the list it is one of, the drawer, as a phone's
 * messengers do; from the list reached so, the app is left (`lib/back-steps.ts`). A drawer the
 * person opened themselves shuts on Back as it did, and a new chat, where the app starts, is left
 * at once.
 */
import { useEffect, useRef, useState } from 'react'

import { endHere, offerList } from '../lib/back-steps.ts'

export function useBackToList(at: {
  readonly phone: boolean
  /** A chat is open and nothing of the workspace stands over it. */
  readonly chat: boolean
  readonly drawer: { readonly open: boolean; readonly set: (open: boolean) => void }
}): void {
  const { phone, chat, drawer } = at
  const [byBack, setByBack] = useState(false)
  const set = useRef(drawer.set)
  set.current = drawer.set
  useEffect(() => {
    if (!phone || !chat || drawer.open) return undefined
    return offerList(() => {
      setByBack(true)
      set.current(true)
    })
  }, [phone, chat, drawer.open])
  useEffect(() => {
    if (!phone || !byBack || !drawer.open) return undefined
    const stop = endHere()
    return () => {
      stop()
      setByBack(false)
    }
  }, [phone, byBack, drawer.open])
}
