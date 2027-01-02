/**
 * What stands round the window's field and its answer: the first line, by what the window is at
 * (`spot-face.ts`), and why an answer ended early.
 */
import type { SessionView } from '@localix-code/contracts'

import type { MenuAsk } from '../../controls/menu.tsx'
import { useHost } from '../../host.tsx'
import { stopWords } from '../../lib/session-facts.ts'
import type { AnswerNow } from './spot-answer.ts'
import type { Face } from './spot-face.ts'
import { SpotSays } from './spot-foot.tsx'
import { SpotHead } from './spot-head.tsx'
import type { Session } from './spot-sessions.tsx'
import { titleOf } from './spot-shown.ts'
import type { SpotTalk } from './spot-talk.ts'

/** The chat's first line, over a field that is its own and holds nothing but what is written. A chat in which something was said names itself there. */
export function First(props: {
  readonly open: { readonly talk: SpotTalk }
  readonly session: SessionView
  readonly answer: AnswerNow
  readonly face: Face
  readonly sessions: readonly Session[]
  /** The list of them is asked for by the keys. */
  readonly ask: MenuAsk | null
}) {
  const { open, session, answer, face, sessions, ask } = props
  const host = useHost()
  return (
    <SpotHead
      talk={open.talk}
      busy={answer.busy}
      // A question the agent did not take is in none of its turns, and still waits over the field.
      asked={session.items.length === 0 && face === 'fresh' ? null : titleOf(session)}
      sessions={sessions}
      ask={ask}
      stop={face === 'asks' ? () => host.post({ type: 'cancel', session: session.id }) : null}
    />
  )
}

/** What there is to say under the field of an answer that is read: why it ended early. */
export function Tells({ face, session }: { readonly face: Face; readonly session: SessionView }) {
  const says = face === 'answer' ? stopWords(session.turn.stopReason) : null
  return says === null ? null : <SpotSays says={says} />
}
