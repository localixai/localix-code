/**
 * A call as a small card, over the app the person is in: whose it is, one thought at a time (what is heard, what the agent
 * does or has answered), the voice and how long it lasts; hold, the session itself, and the end.
 */
import type { ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import { CallEnd, CallHold, CallSound, CallVoice } from './call-parts.tsx'
import type { Call } from './call.ts'
import type { Dictation } from './dictation.ts'

export function CallCard(props: {
  readonly call: Call
  /** The app's picture. */
  readonly lead: ReactNode
  /** The agent is at work. */
  readonly busy: boolean
  /** What the agent does or has said last; null, nothing yet. */
  readonly says: string | null
  readonly dictation: Dictation | null
  readonly open: () => void
}) {
  const { call, lead, busy, says, dictation, open } = props
  return (
    <CallVoice
      className="lx-call-card lx-arrive"
      call={call}
      busy={busy}
      dictation={dictation}
      says={says}
      lead={<span className="lx-call-lead">{lead}</span>}
      open={open}
    >
      <CallSound silent={call.silent === true} />
      <CallHold held={call.held} />
      <IconButton icon="fill" label="Show the Session" onClick={open} />
      <CallEnd />
    </CallVoice>
  )
}
