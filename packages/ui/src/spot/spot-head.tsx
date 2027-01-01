/**
 * The first line of the window over other apps, where there is something to say in it: what the chat is
 * about, whose press lists the sessions; then what goes on in others, a new one, Localix Code's window with it, and Fold.
 */
import type { ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { onMac } from '../workspace/key-table.ts'
import { keyLabel, withKeys } from '../workspace/keys.ts'
import { SpotFold } from './spot-fold.tsx'
import type { SpotPort } from './spot-port.ts'
import type { Session } from './spot-sessions.tsx'
import { NEW_SESSION, SpotSessions } from './spot-sessions.tsx'
import type { SpotTalk } from './spot-talk.ts'

export function SpotHead(props: {
  readonly talk: SpotTalk
  readonly port: SpotPort
  readonly busy: boolean
  /** What was asked in it last; null, nothing yet. */
  readonly asked: string | null
  readonly sessions: readonly Session[]
  readonly others: ReactNode
  readonly ask: MenuAsk | null
}) {
  const { talk, port, busy, asked, sessions, others, ask } = props
  return (
    <div className="lx-spot-head">
      <SpotSessions
        all={sessions}
        pick={talk.pick}
        port={port}
        mark={busy ? 'spinner' : null}
        title={asked || NEW_SESSION}
        ask={ask}
      />
      <span className="lx-spot-gap" />
      {others}
      {asked !== null ? (
        <IconButton
          icon="plus"
          size="sm"
          label={NEW_SESSION}
          title={`${NEW_SESSION} ${keyLabel('cmd+n', onMac())}`}
          onClick={talk.anew}
        />
      ) : null}
      <IconButton
        icon="fill"
        size="sm"
        label="Open in Localix Code"
        title={withKeys('Open in Localix Code', 'open-code')}
        onClick={talk.goesHome}
      />
      <SpotFold talk={talk} />
    </div>
  )
}
