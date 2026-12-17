/**
 * The line at the foot of the conversation that says how the turn stands when nothing else does:
 * "Working 12s" shimmering for the whole turn ("Waiting for you" while a question is open), and, after a turn that ended otherwise than done,
 * why it ended. It stays put while the turn runs: hidden whenever a step showed work itself, it
 * came and went with every tool call and moved everything under it. Past a minute its clock is
 * what offers remote access, where it is off (`remote-hint.tsx`).
 */
import type { TurnState, TurnView } from '@localix-code/contracts'

import { Icon } from '../icons/icon.tsx'
import { stopWords } from '../lib/session-facts.ts'
import { duration } from '../lib/time.ts'
import { ShimmerText } from '../motion/shimmer-text.tsx'
import { useClock } from '../motion/use-clock.ts'
import { HINT_AFTER_MS, RemoteHint } from './remote-hint.tsx'

/**
 * The turn is under way until it ends: running, or waiting on a question. The line stays one row
 * through both, so a state that flips with each tool call (a permission answered at once, a
 * moment's `requires_action`) never takes it away and puts it back.
 */
const UNDER_WAY: { readonly [S in TurnState]: boolean } = {
  idle: false,
  running: true,
  waiting: true,
}

function Working({ since, asking }: { readonly since: number | null; readonly asking: boolean }) {
  const now = useClock(true)
  const ms = since === null ? 0 : Math.max(0, now - since)
  // No spinner of its own: the step at work has one, and two turning marks one over the other
  // read as two things going on. The words shimmer instead, and the time ticks as plain text.
  return (
    <>
      <div className="lx-turn-line" role="status">
        <ShimmerText>{asking ? 'Waiting for you' : 'Working'}</ShimmerText>
        {ms >= 3000 ? <span className="lx-turn-time">{duration(ms)}</span> : null}
      </div>
      {ms >= HINT_AFTER_MS ? <RemoteHint /> : null}
    </>
  )
}

export function TurnLine({
  turn,
  asking,
}: {
  readonly turn: TurnView
  /** A question to the person is open, so the turn waits on them. */
  readonly asking: boolean
}) {
  if (UNDER_WAY[turn.state]) return <Working since={turn.since} asking={asking} />
  const words = stopWords(turn.stopReason)
  if (!words) return null
  return (
    <div className="lx-turn-end" role="note">
      <Icon name="info" size={12} />
      {words}
    </div>
  )
}
