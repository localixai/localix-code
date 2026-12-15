/**
 * A failure a part of the page holds as state (a status that could not be read, an agent's
 * install that stopped, a terminal that would not open), said once as a toast when it comes and
 * again only when it changes: never once per render or per read that fails the same way, and
 * never as a block in the part's place.
 */
import { useEffect, useRef } from 'react'

import type { ToastLook } from './store.ts'
import { showToast } from './store.ts'

export function useSaidOnce(text: string | null, look: ToastLook = 'error'): void {
  const said = useRef<string | null>(null)
  useEffect(() => {
    if (text !== null && text !== said.current) showToast(text, look)
    said.current = text
  }, [text, look])
}
