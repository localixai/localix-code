/**
 * A call in the window over other apps: until the person wants the session itself, the window is the call's card alone
 * (`voice/call-card.tsx`), which leaves the keys to the app under it. The composer stands behind it, whose microphone it is.
 */
import type { SessionView } from '@localix-code/contracts'

import { CallCard } from '../voice/call-card.tsx'
import type { Call } from '../voice/call.ts'
import { shrinkCall, useCallOf } from '../voice/call.ts'
import { AppIcon } from './app-icon.tsx'
import type { Face } from './spot-face.ts'
import { repliedIn, saysOf } from './spot-face.ts'
import type { SpotPort } from './spot-port.ts'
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
  readonly open: { readonly state: SpotState; readonly talk: SpotTalk; readonly port: SpotPort }
  readonly session: SessionView | undefined
  readonly busy: boolean
  readonly shown: boolean
}) {
  const { open, session, busy, shown } = props
  const { look, desk } = open.state
  const call = useCallOf(open.state.session)
  if (!shown || call === null || look === null || session === undefined) return null
  return (
    <CallCard
      call={call}
      lead={<AppIcon app={look.spot.app} desk={desk} port={open.port} />}
      busy={busy}
      says={says(session, call, busy)}
      dictation={open.talk.voice.now()?.dictation ?? null}
      open={() => shrinkCall(false)}
    />
  )
}
