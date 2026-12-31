/**
 * The call in its session, over the field: that it is on, the voice as it is heard, how long it lasts, hold and the end. What
 * is heard stands in the field itself, as any voice's words do.
 */
import type { SessionId } from '@localix-code/contracts'

import { CallEnd, CallHold, CallSound, CallVoice } from './call-parts.tsx'
import { useCallOf } from './call.ts'
import type { Dictate } from './dictation.ts'

export function CallStrip(props: {
  readonly busy: boolean
  readonly covered: boolean
  readonly session: SessionId
  readonly voice: Dictate
}) {
  const { session, voice } = props
  const call = useCallOf(session)
  if (call === null) return null
  return (
    <CallVoice
      className="lx-call-strip lx-arrive"
      busy={!props.covered && props.busy}
      dictation={props.covered ? null : voice.dictation}
      call={call}
    >
      <CallSound silent={call.silent === true} />
      <CallHold held={call.held} />
      <CallEnd />
    </CallVoice>
  )
}
