/**
 * What stands round the window's field and its answer: the first line, by what the window is at
 * (`spot-face.ts`), and why an answer ended early.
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
import type { SpotTalk } from './spot-talk.ts'

interface RoundProps {
  readonly talk: SpotTalk
  readonly port: SpotPort
  /** What goes on in other sessions, while it is small. */
  readonly others: ReactNode
}

/** The window's first line. At work and asking it is all there is of the talk; else it is the head, over a field that is
 *  the chat's own and holds nothing but what is written. A chat in which something was said names itself there. */
export function First(props: {
  readonly open: RoundProps
  readonly session: SessionView
  readonly answer: AnswerNow
  readonly read: ReturnType<typeof useRead>
  readonly face: Face
  readonly sessions: readonly Session[]
  /** The list of them is asked for by the keys. */
  readonly ask: MenuAsk | null
}) {
  const { open, session, answer, read, face, sessions, ask } = props
  const { talk, port, others } = open
  const host = useHost()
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
  return (
    <SpotHead
      talk={talk}
      port={port}
      busy={answer.busy}
      // A question the agent did not take is in none of its turns, and still waits over the field.
      asked={session.items.length === 0 && face === 'fresh' ? null : titleOf(session)}
      sessions={sessions}
      others={others}
      ask={ask}
    />
  )
}

/** What there is to say under the field of an answer that is read: why it ended early. */
export function Tells({ face, session }: { readonly face: Face; readonly session: SessionView }) {
  const says = face === 'answer' ? stopWords(session.turn.stopReason) : null
  return says === null ? null : <SpotSays says={says} />
}
