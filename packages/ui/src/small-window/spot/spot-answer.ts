/**
 * What the talk of the window over other apps has come to, as its parts draw it (`spot-open.tsx`):
 * whether the agent is at work, and what it has answered.
 */
import type { SessionView } from '@localix-code/contracts'
import { useMemo } from 'react'

import { BUSY } from '../../lib/session-facts.ts'
import { answeredIn } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'

export interface AnswerNow {
  readonly busy: boolean
  /** The last answer as it is read, for Copy; empty, there is none yet. */
  readonly said: string
}

const NO_ANSWER: AnswerNow = { busy: false, said: '' }

export function useAnswer(
  session: SessionView | undefined,
  { starting }: Pick<SpotState, 'starting'>,
): AnswerNow {
  return useMemo(() => {
    if (session === undefined) return { ...NO_ANSWER, busy: starting }
    const { items } = shownSession(session)
    return {
      busy: starting || BUSY[session.turn.state],
      said: answeredIn(items),
    }
  }, [session, starting])
}
