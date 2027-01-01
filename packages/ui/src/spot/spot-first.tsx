/**
 * What stands round the window's field and its answer: the first line, by what the window is at
 * (`spot-face.ts`), and what there is to say of an answer.
 */
import type { SessionView } from '@localix-code/contracts'
import type { ReactNode } from 'react'

import type { MenuAsk } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { stopWords } from '../lib/session-facts.ts'
import type { AnswerNow, useRead } from './spot-answer.ts'
import type { Face } from './spot-face.ts'
import { SpotSays } from './spot-foot.tsx'
import { SpotHead } from './spot-head.tsx'
import { SpotLine } from './spot-line.tsx'
import type { SpotPort } from './spot-port.ts'
import type { Session } from './spot-sessions.tsx'
import { titleOf } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

interface RoundProps {
  readonly state: SpotState
  readonly talk: SpotTalk
  readonly port: SpotPort
  /** What goes on in other sessions, while it is small. */
  readonly others: ReactNode
  readonly sessions: readonly Session[]
  /** The list of them is asked for by the keys. */
  readonly ask: MenuAsk | null
}

/** The window's first line. At work and asking it is all there is of the talk; else it is the head, over a field that is
 *  the chat's own and holds nothing but what is written. A chat in which something was said names itself there. */
export function First(props: {
  readonly open: Omit<RoundProps, 'sessions' | 'ask'>
  readonly session: SessionView
  readonly answer: AnswerNow
  readonly read: ReturnType<typeof useRead>
  readonly face: Face
  readonly sessions: readonly Session[]
  readonly ask: MenuAsk | null
}) {
  const { open, session, answer, read, face, sessions, ask } = props
  const { state, talk, port, others } = open
  const host = useHost()
  const { look, desk } = state
  if (look === null || desk === null) return null
  if (face === 'works' || face === 'asks')
    return (
      <SpotLine
        sessions={sessions}
        port={port}
        mark={face === 'asks' ? 'warn' : 'spinner'}
        says={answer.says}
        others={others}
        talk={talk}
        unfold={read.unfold}
        session={session.id}
        ask={ask}
        stop={() => host.post({ type: 'cancel', session: session.id })}
      />
    )
  // A question the agent did not take is in none of its turns, and still waits over the field.
  const words = titleOf(session) || look.spot.app.name
  return (
    <SpotHead
      state={state}
      talk={talk}
      port={port}
      busy={answer.busy}
      asked={session.items.length === 0 && face === 'fresh' ? null : words}
      sessions={sessions}
      others={others}
      ask={ask}
    />
  )
}

/** What there is to say under the field: what has just come of something, and of an answer that is read why it ended early. */
export function Tells(props: {
  readonly face: Face
  readonly note: string | null
  readonly session: SessionView
}) {
  const { face, note, session } = props
  const isRead = face === 'answer'
  const says = note ?? (isRead ? stopWords(session.turn.stopReason) : null)
  return (!isRead && face !== 'fresh') || says === null ? null : <SpotSays says={says} />
}
