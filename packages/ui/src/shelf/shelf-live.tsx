/**
 * A call on the shelf. At rest the sliver is a little bar with the voice in it, as it is heard, and the clock: green while the person is, white while the agent is, still on hold. Open, its
 * first marks are the call's: the voice, which leads to its chat, hold, and the end; the sessions stand apart after them. What is said looks out beside the bar
 * for as long as it is news.
 */
import type { MotionValue } from 'motion/react'
import { motion, useTransform } from 'motion/react'
import type { RefObject } from 'react'
import { useEffect, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { Edge } from '../lib/screen-edge.ts'
import { ripples, VoiceBars } from '../voice/voice-bars.tsx'
import type { OnCall } from './shelf-item.ts'
import { CALL_WORDS } from './shelf-item.ts'
import { LIVE_ACROSS } from './shelf-room.ts'
import { placed } from './shelf-shape.ts'

/** So long words stay beside the bar once no more of them come, and the agent's, which are heard as well. */
const STAYS_MS = { heard: 2200, said: 4500 } as const

/** How loud the person is goes to the bars as it comes, with no drawing of the page. */
export function useLoud(place: RefObject<HTMLElement | null>, loud: OnCall['loud']): void {
  useEffect(() => loud?.(ripples(() => place.current)), [place, loud])
}

/** What is said now, while it is news; empty, nothing. */
export function useWords(call: OnCall | null): string {
  const [shown, setShown] = useState('')
  const says = call?.says ?? ''
  const stays = call?.isHeard === true ? STAYS_MS.heard : STAYS_MS.said
  useEffect(() => {
    setShown(says)
    if (says === '') return undefined
    const timer = setTimeout(() => setShown(''), stays)
    return () => clearTimeout(timer)
  }, [says, stays])
  return shown
}

/** The voice, or, on hold, that it is. */
export const CallWave = ({ phase }: Pick<OnCall, 'phase'>) => (
  <span className="lx-shelf-wave" data-phase={phase}>
    {phase === 'held' ? <Icon name="pause" size={15} /> : <VoiceBars />}
  </span>
)

/** The bar that the shelf is at rest. */
export function Live(props: {
  readonly call: OnCall
  readonly open: MotionValue<number>
  readonly live: MotionValue<number>
  readonly edge: Edge
  readonly middle: number
  readonly deep: number
  /** One of the sessions waits for the person. */
  readonly isAsked: boolean
}) {
  const { call, open, live, edge, middle, deep, isAsked } = props
  const { x, y } = placed[edge](LIVE_ACROSS, middle, deep)
  const opacity = useTransform([open, live], ([wide = 0, there = 0]: number[]) =>
    Math.max(0, Math.min(1, there * 1.6 - 0.6) * (1 - wide * 3)),
  )
  return (
    <motion.span
      className="lx-shelf-live"
      data-phase={call.phase}
      style={{ x, y, opacity }}
      role="status"
      aria-label={CALL_WORDS[call.phase]}
    >
      <span>
        <CallWave phase={call.phase} />
        <span className="lx-shelf-clock">{call.clock}</span>
        {isAsked ? <span className="lx-shelf-speck" data-is="asks" /> : null}
      </span>
    </motion.span>
  )
}

/** The card of the call: with whom, what it is at and how long it lasts, and what is said. */
export const CallTold = ({
  call,
  press,
}: {
  readonly call: OnCall
  readonly press: () => void
}) => (
  <div className="lx-shelf-told">
    <button type="button" className="lx-shelf-words" tabIndex={-1} onClick={press}>
      <span className="lx-shelf-name">{call.name}</span>
      <span className="lx-shelf-is" data-is={call.phase === 'listens' ? 'said' : 'works'}>
        {CALL_WORDS[call.phase]} {call.clock}
      </span>
      <span className="lx-shelf-says" data-heard={call.isHeard || undefined}>
        {call.says || 'Say what to do next'}
      </span>
    </button>
  </div>
)

/** What is said, alone. */
export const CallSays = ({ call, says }: { readonly call: OnCall; readonly says: string }) => (
  <p className="lx-shelf-caption" data-heard={call.isHeard || undefined} dir="auto">
    <span>{says}</span>
  </p>
)
