/**
 * A call as a small card, over the app the person is in: whose it is, one thought at a time (what is heard, what the agent
 * does or has answered), the voice and how long it lasts; hold, the session itself, and the end.
 */
import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'

import { IconButton } from '../controls/button.tsx'
import type { CallPhase } from './call-parts.tsx'
import { CallEnd, CallHold, CallSound, CallVoice } from './call-parts.tsx'
import type { Call } from './call.ts'
import type { Dictation } from './dictation.ts'
import { textOf } from './words.ts'

const NEVER = () => () => undefined
const NOTHING = () => ''
const WORDS: { readonly [P in CallPhase]: string } = {
  listens: 'Listening…',
  works: 'Working…',
  held: 'On hold',
}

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
  const heard = useSyncExternalStore(
    dictation?.subscribe ?? NEVER,
    dictation === null ? NOTHING : () => textOf(dictation.now().words),
  )
  const phase = call.held ? 'held' : busy ? 'works' : 'listens'
  return (
    <CallVoice
      className="lx-call-card lx-arrive"
      call={call}
      phase={phase}
      dictation={dictation}
      says={phase === 'held' ? WORDS.held : heard || says || WORDS[phase]}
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
