/**
 * The line at the foot of the conversation that says how the turn stands when nothing else does:
 * "Working 12s" shimmering while the agent is at work between visible steps, and, after a turn
 * that ended otherwise than done, why it ended.
 */
import type { TurnView } from '@localix-acp/contracts'

import { Icon } from '../icons/icon.tsx'
import { stopWords } from '../lib/session-facts.ts'
import { RollingNumber } from '../motion/rolling-number.tsx'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useClock } from '../motion/use-clock.ts'

function Working({ since }: { readonly since: number | null }) {
  const now = useClock(true)
  const seconds = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000))
  return (
    <div className="lx-turn-line" role="status">
      <span className="lx-spinner" aria-hidden="true" />
      <ShimmerText>Working</ShimmerText>
      {seconds >= 3 && seconds < 600 ? (
        <RollingNumber value={seconds} suffix="s" className="lx-turn-time" />
      ) : null}
    </div>
  )
}

export function TurnLine({
  turn,
  working,
}: {
  readonly turn: TurnView
  readonly working: boolean
}) {
  if (working) return <Working since={turn.since} />
  const words = stopWords(turn.stopReason)
  if (!words) return null
  return (
    <div className="lx-turn-end" role="note">
      <Icon name="info" size={12} />
      {words}
    </div>
  )
}
