/**
 * What the host's keeper of localixd tells (`keeper.ts`), read live: asked once as a place shows,
 * then each change the keeper tells. Null where the host keeps no localixd.
 */
import { useEffect, useState } from 'react'

import { useSlots } from '../slots.tsx'
import type { Keeper, KeeperTold } from './keeper.ts'
import { NOTHING_TOLD } from './keeper.ts'

/** The host's keeper, and what it tells now; null for both where there is none. */
export function useKeeper(): { readonly keeper: Keeper; readonly told: KeeperTold } | null {
  const keeper = useSlots().keeper ?? null
  const [told, setTold] = useState<KeeperTold>(NOTHING_TOLD)
  useEffect(() => {
    if (keeper === null) return undefined
    let live = true
    const stop = keeper.watch((next) => live && setTold(next))
    void keeper.told().then(
      (next) => live && setTold(next),
      // A shell that cannot answer now still tells each change: the next one is drawn.
      () => undefined,
    )
    return () => {
      live = false
      stop()
    }
  }, [keeper])
  return keeper === null ? null : { keeper, told }
}
