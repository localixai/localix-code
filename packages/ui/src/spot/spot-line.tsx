/**
 * The window's one line while its agent works or waits for a word: the sessions, what the agent is at in
 * its own words, the other apps' pictures, Stop and Fold, always at the same end. A press on the words
 * unfolds the talk, to read along or to say more.
 */
import type { SessionId } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { holdCall } from '../voice/call.ts'
import { useHeardNow } from '../voice/stop-ear.ts'
import type { Mark } from './app-icon.tsx'
import { SpotFold } from './spot-fold.tsx'
import type { SpotPort } from './spot-port.ts'
import type { Session } from './spot-sessions.tsx'
import { SpotSessions } from './spot-sessions.tsx'
import type { SpotTalk } from './spot-talk.ts'

export function SpotLine(props: {
  readonly sessions: readonly Session[]
  readonly port: SpotPort
  readonly mark: Mark
  readonly says: string
  readonly others: ReactNode
  readonly talk: SpotTalk
  readonly unfold: () => void
  readonly stop: () => void
  readonly session: SessionId
  readonly ask: MenuAsk | null
}) {
  const { sessions, port, mark, says, others, talk, unfold, stop, session, ask } = props
  const heard = useHeardNow(session)
  return (
    <div className="lx-spot-line" role="group" aria-label="The agent is at work">
      <SpotSessions all={sessions} pick={talk.pick} port={port} mark={mark} ask={ask} />
      <button
        type="button"
        className="lx-spot-line-open"
        aria-expanded={false}
        title="Show the session"
        onClick={unfold}
      >
        <span className="lx-spot-says" role="status">
          {says}
        </span>
      </button>
      {heard !== null ? (
        <>
          <span className="lx-spot-line-hears">{heard === '' ? 'Just speak' : heard}</span>
          <IconButton icon="pause" size="sm" label="Hold the Call" onClick={() => holdCall(true)} />
        </>
      ) : null}
      {others}
      <IconButton icon="stop" size="sm" label="Stop" onClick={stop} />
      <SpotFold talk={talk} />
    </div>
  )
}
