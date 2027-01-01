/**
 * The chats, as the window over other apps has them, and the way from one to another: the window's own by its
 * mark, with how it stands; then, where there is something to say of it, what the chat is called, and an arrow down: a press lists
 * Localix Code's chats, the last one first, each by its title, its project and when something was said in
 * it. One that is picked goes on there and then. With one alone there is nothing to press.
 */
import type { TurnState, ViewState } from '@localix-code/contracts'
import { useMemo } from 'react'

import type { MenuAsk } from '../../controls/menu.tsx'
import { Menu } from '../../controls/menu.tsx'
import type { SessionMarkProps } from '../../controls/session-mark.tsx'
import { svgOf } from '../../controls/session-mark.tsx'
import { useHost } from '../../host.tsx'
import { Icon } from '../../icons/icon.tsx'
import { basename } from '../../lib/paths.ts'
import { timeLabel } from '../../lib/time.ts'
import { keyLabel } from '../../workspace/keys.ts'
import { onMac } from '../../workspace/key-table.ts'
import type { Mark } from './spot-icon.tsx'
import { SessionIcon } from './spot-icon.tsx'
import { titleOf } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'

/** The keys that list them, as they search the sessions of Localix Code. */
export const SESSIONS_KEYS = 'cmd+shift+a'

/** What a chat is called that nothing was asked in. */
export const NEW_SESSION = 'New Session'

/** One of them. */
export interface Session {
  readonly id: string
  readonly led: SessionMarkProps
  /** What it is called; empty, nothing was said yet. */
  readonly title: string
  /** Its project, where it is another one than the window's; null, the same. */
  readonly project: string | null
  /** When something was last said in it; null, it is the window's own. */
  readonly last: number | null
  readonly mark: Mark | null
}

/** So many are told apart in a menu; the rest are found in Localix Code. */
const LISTED_MOST = 40

const MARKS: { readonly [S in TurnState]: Mark | null } = {
  idle: null,
  running: 'spinner',
  waiting: 'warn',
}

/** All there are, the window's own first, then as Localix Code lists them. */
export function useSessions(state: SpotState, view: ViewState): readonly Session[] {
  return useMemo(() => {
    const { session: own, now, unread } = state
    const mine = Object.values(view.open).find(({ id }) => id === own)
    const row = view.sessions.find(({ id }) => id === own)
    const { harnesses } = view.connection
    const first: Session = {
      id: own ?? '',
      led: { of: row ?? mine, svg: svgOf(row ?? mine, harnesses) },
      title: row?.title || titleOf(mine),
      project: null,
      last: null,
      mark: null,
    }
    const others = view.sessions
      .filter(({ id, title }) => id !== own && title !== '')
      .toSorted((a, b) => b.orderAt - a.orderAt)
      .slice(0, LISTED_MOST)
      .map((other): Session => ({
        id: other.id,
        led: { of: other, svg: svgOf(other, harnesses) },
        title: other.title,
        project: other.cwd === now?.folder ? null : basename(other.cwd),
        last: other.updatedAt,
        mark: unread.has(other.id) ? 'check' : MARKS[other.turn],
      }))
    return [first, ...others]
  }, [state, view])
}

interface SwitchProps {
  readonly all: readonly Session[]
  readonly mark?: Mark | null
  readonly pick: (session: string) => void
  /** What the window's session is about; none, the line it stands in says something else. */
  readonly title?: string | undefined
  /** The list is asked for by the keys. */
  readonly ask?: MenuAsk | null
}

/** Where one was, and when. */
const detailOf = ({ project, last }: Session, now: number): string =>
  [project, last === null ? null : timeLabel(last, now)].filter((each) => each !== null).join(' · ')

export function SpotSessions(props: SwitchProps) {
  const { all, pick, mark = null, title, ask = null } = props
  const host = useHost()
  const now = Date.now()
  const words = title === undefined ? null : <span className="lx-spot-note">{title}</span>
  const [own] = all
  const lead = own === undefined ? null : <SessionIcon {...own.led} mark={mark} />
  if (all.length < 2)
    return (
      <span className="lx-spot-switch" title={title}>
        {lead}
        {words}
      </span>
    )
  return (
    <Menu
      label="Sessions"
      filter="Find a session"
      restore={() => host.signal({ type: 'focus' })}
      openAsk={ask}
      entries={all.map((session, at) => ({
        id: session.id,
        label: session.title === '' ? NEW_SESSION : session.title,
        lead: <SessionIcon {...session.led} mark={session.mark} />,
        checked: at === 0,
        detail: detailOf(session, now),
      }))}
      pick={({ id }) => pick(id)}
      trigger={(trigger) => (
        <button
          {...trigger}
          type="button"
          className="lx-spot-switch"
          aria-label={`Sessions: ${all.length}`}
          title={`Sessions ${keyLabel(SESSIONS_KEYS, onMac())}`}
        >
          {lead}
          {words}
          <Icon name="chevron-down" size={12} />
        </button>
      )}
    />
  )
}
