/**
 * The time now, ticking once a second while `active` and still otherwise. Each tick is a timer
 * for the next whole second, one known due moment (LS-EVT-1), so a live elapsed time ("Thinking
 * 12s") counts without a periodic timer, and nothing ticks once the turn is done.
 */
import { useEffect, useState } from 'react'

export function useClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const at = Date.now()
      setNow(at)
      timer = setTimeout(tick, 1000 - (at % 1000) + 5)
    }
    tick()
    return () => clearTimeout(timer)
  }, [active])
  return now
}
