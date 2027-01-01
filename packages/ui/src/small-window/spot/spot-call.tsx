/**
 * A call in the window over other apps: until the person wants the session itself, the window is the call's card alone
 * (`voice/call-card.tsx`), which leaves the keys to the app under it. The composer stands behind it, whose microphone it is.
 */
import type { SessionView, ViewState } from '@localix-code/contracts'

import { svgOf } from '../../controls/session-mark.tsx'
import { CallCard } from '../../voice/call-card.tsx'
import type { Call } from '../../voice/call.ts'
import { shrinkCall, useCallOf } from '../../voice/call.ts'
import { SessionIcon } from './spot-icon.tsx'
import type { Face } from './spot-face.ts'
import { repliedIn, saysOf } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

/** What the window is drawn as, where a call may be on: a question is answered in the window itself. */
export function useCallFace(session: SpotState['session'], face: Face): Face {
  const isSmall = useCallOf(session)?.small === true
  return isSmall && face !== 'asks' ? 'call' : face
}

/** What the agent is at, or has answered since the call began; null, nothing yet. */
function says(session: SessionView, { begun }: Call, busy: boolean): string | null {
  const { items } = shownSession(session)
  if (busy) return saysOf(items)
  return (session.turn.since ?? 0) < begun ? null : repliedIn(items)
}

export function SpotCall(props: {
  readonly talk: SpotTalk
  readonly view: ViewState
  readonly session: SessionView | undefined
  readonly busy: boolean
  readonly shown: boolean
}) {
  const { talk, view, session, busy, shown } = props
  const call = useCallOf(session?.id ?? null)
  if (!shown || call === null || session === undefined) return null
  const of = view.sessions.find(({ id }) => id === session.id) ?? session
  return (
    <CallCard
      call={call}
      lead={<SessionIcon of={of} svg={svgOf(of, view.connection.harnesses)} mark={null} />}
      busy={busy}
      says={says(session, call, busy)}
      dictation={talk.voice.now()?.dictation ?? null}
      open={() => shrinkCall(false)}
    />
  )
}
