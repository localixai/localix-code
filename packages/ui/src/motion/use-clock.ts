/**
 * The time now, ticking once a second, or a longer `step`, while `active` and still otherwise. Each tick is a timer
 * for the next whole one, one known due moment (LS-EVT-1), so a live elapsed time ("Thinking
 * 12s") counts without a periodic timer, and nothing ticks once the turn is done.
 */
import { useEffect, useState } from 'react'

export function useClock(active: boolean, step = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      const at = Date.now()
      setNow(at)
      timer = setTimeout(tick, step - (at % step) + 5)
    }
    tick()
    return () => clearTimeout(timer)
  }, [active, step])
  return now
}
