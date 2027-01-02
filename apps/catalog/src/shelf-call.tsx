/**
 * A call for the shelf's frames (`shelf-frame.tsx`): held in one phase (`&call=<phase>`), or acted (`&call=acted`), as one goes: the person speaks, the agent works and then answers, again and again.
 */
import type { CallPhase, OnCall, ShelfItem } from '@localix-code/ui/catalog'
import { useEffect, useMemo, useState } from 'react'

const none = () => undefined
const HEARD = 'And run the tests of the checkout before you push it'
const SAID = 'Done. The totals agree now, and all of the checkout’s tests pass.'

/** What goes on at each moment, in tenths of a second from the beginning. */
const TURN = [
  { until: 8, phase: 'listens' },
  { until: 38, phase: 'listens', says: HEARD },
  { until: 60, phase: 'works' },
  { until: 105, phase: 'speaks', says: SAID },
  { until: 120, phase: 'listens' },
] as const

const TURN_ENDS = 120

const PHASES: readonly CallPhase[] = ['ready', 'listens', 'speaks', 'works', 'held']

const two = (part: number): string => String(part).padStart(2, '0')

/** Calls `run` at each frame with the time, until the returned call. */
function eachFrame(run: (now: number) => void): () => void {
  let frame = requestAnimationFrame(function next(now) {
    run(now)
    frame = requestAnimationFrame(next)
  })
  return () => cancelAnimationFrame(frame)
}

/** As loud as somebody speaks: by words, with rests between them. */
const loudAt = (ms: number): number =>
  Math.max(0, 0.62 + 0.3 * Math.sin(ms / 90) + 0.16 * Math.sin(ms / 37)) *
  (Math.sin(ms / 420) > -0.7 ? 1 : 0.1)

/** The moment of the turn, as it is acted or held: what the call is at, and what is said by then. */
function momentAt(tenth: number, fixed: CallPhase | undefined): Pick<OnCall, 'phase' | 'says'> {
  if (fixed !== undefined)
    return { phase: fixed, says: fixed === 'listens' ? HEARD : fixed === 'speaks' ? SAID : '' }
  const at = tenth % TURN_ENDS
  const from = TURN.findIndex(({ until }) => at < until)
  const turn = TURN[from] ?? TURN[0]
  const whole = 'says' in turn ? turn.says : ''
  if (turn.phase !== 'listens') return { phase: turn.phase, says: whole }
  // Heard words come one by one.
  const words = Math.ceil((at - (TURN[from - 1]?.until ?? 0)) / 2.4)
  return { phase: turn.phase, says: whole.split(' ').slice(0, words).join(' ') }
}

/** The tenths of a second since the call began, while it is on. */
function useTenths(isOn: boolean): number {
  const [tenth, setTenth] = useState(0)
  useEffect(() => {
    if (!isOn) return undefined
    const since = performance.now()
    return eachFrame((now) => setTenth(Math.max(0, Math.floor((now - since) / 100))))
  }, [isOn])
  return tenth
}

export function useActedCall(asked: string | null, of: ShelfItem | undefined): OnCall | null {
  const [held, setHeld] = useState(false)
  const [over, setOver] = useState(false)
  const isOn = asked !== null && !over
  const tenth = useTenths(isOn)
  const now = momentAt(
    tenth,
    PHASES.find((each) => each === asked),
  )
  const { phase, says } = held ? ({ phase: 'held', says: '' } as const) : now
  const isHeard = phase === 'listens' && says !== ''
  const loud = useMemo(
    () => (tell: (level: number) => void) => {
      if (!isHeard) return none
      const stop = eachFrame((at) => tell(loudAt(at)))
      return () => (stop(), tell(0), tell(0), tell(0))
    },
    [isHeard],
  )
  if (!isOn) return null
  const seconds = 134 + Math.floor(tenth / 10)
  return {
    of: of?.id ?? null,
    name: of?.name ?? 'On a call',
    phase,
    clock: <time>{`${Math.floor(seconds / 60)}:${two(seconds % 60)}`}</time>,
    says,
    isHeard,
    item: of,
    asks: of?.is === 'asks' ? of : undefined,
    hold: () => setHeld((was) => !was),
    end: () => setOver(true),
    loud,
  }
}
