/**
 * The first line of the window over other apps, where there is something to say in it: what the chat is
 * about, whose press lists the sessions; then a new one, Localix Code's window with it, and Fold.
 */

import { IconButton } from '../../controls/button.tsx'
import type { MenuAsk } from '../../controls/menu.tsx'
import { onMac } from '../../workspace/key-table.ts'
import { keyLabel, withKeys } from '../../workspace/keys.ts'
import { SpotFold } from './spot-fold.tsx'
import type { Session } from './spot-sessions.tsx'
import { NEW_SESSION, SpotSessions } from './spot-sessions.tsx'
import type { SpotTalk } from './spot-talk.ts'

export function SpotHead(props: {
  readonly talk: SpotTalk
  readonly busy: boolean
  /** What was asked in it last; null, nothing yet. */
  readonly asked: string | null
  readonly sessions: readonly Session[]
  readonly ask: MenuAsk | null
  /** Ends the work of an agent that asks: its question has the place of the field, and of Stop with that. */
  readonly stop: (() => void) | null
}) {
  const { talk, busy, asked, sessions, ask, stop } = props
  return (
    <div className="lx-spot-head">
      <SpotSessions
        all={sessions}
        pick={talk.pick}
        mark={stop === null ? (busy ? 'spinner' : null) : 'warn'}
        title={asked || NEW_SESSION}
        ask={ask}
      />
      <span className="lx-spot-gap" />
      {stop === null ? null : <IconButton icon="stop" size="sm" label="Stop" onClick={stop} />}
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
