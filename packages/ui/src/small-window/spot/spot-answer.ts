/**
 * What the talk of the window over other apps has come to, as its parts draw it (`spot-open.tsx`):
 * what the agent is at, what it has answered, and whether there is more to read than one line holds.
 */
import type { SessionView } from '@localix-code/contracts'
import { useEffect, useMemo, useState } from 'react'

import { BUSY } from '../../lib/session-facts.ts'
import { answeredIn, askedIn, isLong, saysOf } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'

export interface AnswerNow {
  readonly busy: boolean
  /** What the window's line says while the agent is at work: what that is at; until it says, what it was asked. */
  readonly says: string
  /** The last answer as it is read, for Copy; empty, there is none yet. */
  readonly said: string
}

const NO_ANSWER: AnswerNow = { busy: false, says: '', said: '' }

export function useAnswer(
  session: SessionView | undefined,
  { starting }: Pick<SpotState, 'starting'>,
): AnswerNow {
  return useMemo(() => {
    if (session === undefined) return { ...NO_ANSWER, busy: starting }
    const { items } = shownSession(session)
    return {
      busy: starting || BUSY[session.turn.state],
      says: saysOf(items) ?? (askedIn(items) || 'Thinking'),
      said: answeredIn(items),
    }
  }, [session, starting])
}

const messagesOf = (session: SessionView | undefined): number =>
  session?.items.filter((item) => 'echo' in item).length ?? 0

/** Whether there is more to read than the line holds: words that are long, once they are, till the
 *  next question; and where the person has unfolded it (`unfolded`). */
export function useRead(
  session: SessionView | undefined,
  { turn }: Pick<SpotState, 'turn'>,
  { said }: AnswerNow,
) {
  const at = `${turn} ${messagesOf(session)}`
  const [read, setRead] = useState({ at, long: false, unfolded: false })
  const now = read.at === at ? read : { at, long: false, unfolded: false }
  const long = now.long || isLong(said)
  useEffect(() => {
    if (long)
      setRead((last) => (last.at === at ? { ...last, long } : { at, long, unfolded: false }))
  }, [at, long])
  return {
    unfolded: now.unfolded,
    open: now.unfolded || long,
    unfold: () => setRead({ ...now, long, unfolded: true }),
  }
}
