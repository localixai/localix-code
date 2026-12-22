/**
 * The warm windows of a page that turns in place (`window-pool.ts`), for every host that keeps
 * them: one pool for as long as the page's window is drawn, and `reroute`, which draws the window
 * again once its address moved.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { WarmWindowPool } from '../src/host/window-pool.ts'

export function useWarmWindows() {
  const held = useRef<WarmWindowPool | null>(null)
  held.current ??= new WarmWindowPool()
  /** How often the window moved in place: zero until it first does. */
  const [tick, setTick] = useState(0)
  const reroute = useCallback(() => setTick((n) => n + 1), [])
  useEffect(() => () => held.current?.dispose(), [])
  return { pool: held.current, tick, reroute }
}
