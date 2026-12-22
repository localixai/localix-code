/**
 * Whether the person is at this window, told to the core (`term.looking`): the page is shown and
 * has the keys. A terminal shown in a window the person is not at is out of sight, so a long
 * command that ends there is news for them (Commands Finished). Told as it changes, and once as the
 * workspace shows.
 */
import { useEffect } from 'react'

import { atPage, followAtPage } from '../lib/at-page.ts'
import type { PageStore } from '../page/store.ts'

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
    return followAtPage(tell)
  }, [store])
}
