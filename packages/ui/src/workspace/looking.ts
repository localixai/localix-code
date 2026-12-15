/**
 * Whether the person is at this window, told to the core (`term.looking`): the page is shown and
 * has the keys. A terminal shown in a window the person is not at is out of sight, so a long
 * command that ends there is news for them (Commands Finished). Told as it changes, and once as the
 * workspace shows.
 */
import { useEffect } from 'react'

import type { PageStore } from '../page/store.ts'

/** Whether the person is at the page now. */
const atPage = (): boolean => document.visibilityState === 'visible' && document.hasFocus()

export function useLooking(store: PageStore): void {
  useEffect(() => {
    let told: boolean | null = null
    const tell = () => {
      const looking = atPage()
      if (looking === told) return
      told = looking
      store.host.post({ type: 'term.looking', looking })
    }
    tell()
    window.addEventListener('focus', tell)
    window.addEventListener('blur', tell)
    document.addEventListener('visibilitychange', tell)
    return () => {
      window.removeEventListener('focus', tell)
      window.removeEventListener('blur', tell)
      document.removeEventListener('visibilitychange', tell)
    }
  }, [store])
}
