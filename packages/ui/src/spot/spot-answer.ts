/**
 * What the talk of the window over other apps has come to, as its parts draw it (`spot-open.tsx`):
 * the answer with what the person chose of it, what the agent is at, and whether there is more to
 * read than one line holds.
 */
import type { SessionView } from '@localix-code/contracts'
import { useEffect, useMemo, useState } from 'react'

import { DEEDS } from './deeds.ts'
import type { Turned } from './result.ts'
import { givesText, turnedOf } from './result.ts'
import { askedIn, isLong, saysOf } from './spot-face.ts'
import type { Answered } from './spot-foot.tsx'
import type { SpotHow } from './spot-port.ts'
import type { Picked } from './spot-result.tsx'
import { isClean, NONE_PICKED, textOf } from './spot-result.tsx'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

const NO_TURN: Turned = { result: null, inside: null, idea: null, busy: false, said: '' }

const givesOf = (asked: SpotState['asked']) =>
  asked === null || asked === 'own' ? null : DEEDS[asked].gives

/** A text made of theirs goes in its place or behind it; one that is of none, where their caret is. */
function howOf({ asked, look }: SpotState): SpotHow {
  const gives = givesOf(asked)
  if (gives === null || look === null || look.text === '') return 'here'
  return gives === 'after' ? 'after' : 'instead'
}

export type AnswerNow = ReturnType<typeof useAnswer>

/** What the session has come to since it was asked. */
function useTurned(session: SessionView | undefined, { asked, look }: SpotState): Turned {
  const typed = look?.text ?? ''
  return useMemo(
    () =>
      session === undefined || asked === null ? NO_TURN : turnedOf(session, givesOf(asked), typed),
    [session, asked, typed],
  )
}

/** The answer, what of it is chosen, and putting it in; its idea is kept as it comes. */
export function useAnswer(session: SessionView | undefined, state: SpotState, talk: SpotTalk) {
  const { turn } = state
  const { idea, said, inside, ...turned } = useTurned(session, state)
  const busy = turned.busy || state.starting
  const clean = !busy && isClean(turned.result)
  const result = clean ? null : turned.result
  const [picked, pick] = useState<Picked>(NONE_PICKED)
  const messages = messagesOf(session)
  // Another question's answer starts with nothing chosen.
  useEffect(() => pick(NONE_PICKED), [messages, turn])
  useEffect(() => {
    if (idea !== null) talk.puts.idea(idea)
    // Once for an answer: it is parsed again at each draw.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [idea?.title, messages])
  const put = () => {
    const text = textOf(result, picked) ?? inside
    if (text !== null && !busy) talk.puts.put(text, howOf(state))
  }
  const says = session === undefined ? '' : saysIn(session, state)
  return { result, inside, clean, busy, says, said, picked, pick, put }
}

/** What the window's line says while the agent is at work: it is done as soon as that says so. */
const saysIn = (session: SessionView, { finished }: SpotState): string =>
  finished === session.id ? 'Done' : saysNow(shownSession(session).items)

/** What the agent is at; until it says, what it was asked. */
const saysNow = (items: SessionView['items']): string =>
  saysOf(items) ?? (askedIn(items) || 'Thinking')

const messagesOf = (session: SessionView | undefined): number =>
  session?.items.filter((item) => 'echo' in item).length ?? 0

/** Whether there is more to read than the line holds: words that are long, once they are, till the
 *  next question; a text for the app; and where the person has unfolded it (`unfolded`). */
export function useRead(
  session: SessionView | undefined,
  { turn, asked }: SpotState,
  { result, said }: AnswerNow,
) {
  const at = `${turn} ${messagesOf(session)}`
  const [read, setRead] = useState({ at, long: false, unfolded: false })
  const now = read.at === at ? read : { at, long: false, unfolded: false }
  const gives = givesOf(asked)
  const long = now.long || isLong(said) || (gives !== null && givesText(gives) && result !== null)
  useEffect(() => {
    if (long)
      setRead((last) => (last.at === at ? { ...last, long } : { at, long, unfolded: false }))
  }, [at, long])
  return {
    unfolded: now.unfolded,
    open: now.unfolded || long,
    unfold: () => setRead({ ...now, long, unfolded: true }),
  }
}

/** Whether the last answer is a text for the app, drawn as one and not among the words of the talk. */
export const isDrawnApart = ({ asked }: SpotState, { result, clean, busy }: AnswerNow): boolean => {
  const gives = givesOf(asked)
  return result !== null || clean || (gives !== null && busy && givesText(gives))
}

/** The answer as the line under the field needs it. */
export function answeredOf(answer: AnswerNow): Answered {
  const { result, inside, clean, busy, said, picked, put } = answer
  const text = textOf(result, picked)
  const chat = said === '' || clean ? null : said
  return {
    busy,
    clean,
    copies: result === null ? chat : text,
    put: text === null && inside === null ? null : put,
  }
}
