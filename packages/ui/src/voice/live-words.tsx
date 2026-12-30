/**
 * The words of a voice where they will stand, in the field at the caret: each comes in out of a
 * short blur as it is heard, in the soft ink while the computer may still change it, and takes the
 * text's own as it settles. One it thinks better of is exchanged in place. Under Reduce Motion they
 * only fade. Until the first one an empty field says what there is to say. Assistive tools hear the text once, when it is the message's (`aria-hidden`).
 */
import { Fragment, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import { showRow } from '../lib/scroll-own.ts'
import { useSlots } from '../slots.tsx'
import type { Dictation } from './dictation.ts'
import { VoiceHints } from './voice-hints.tsx'

/** Words that came together follow one another this closely, and no longer than this many. */
const TURN_MS = 35
const TURNS = 6

const LISTENS = ['Listening…'] as const
const CHAT_HINTS = ['Say what to do next'] as const
const END_HINT = 'Say “hang up” to end the call'

/** What may be said: a message, and, on a call, what the window does itself. */
function useHints(onCall: boolean): readonly string[] {
  const { small } = useSlots()
  return onCall ? [...LISTENS, ...(small?.hints ?? CHAT_HINTS), END_HINT] : LISTENS
}

export function LiveWords(props: {
  readonly dictation: Dictation
  /** A word stands right before them: they start with a space. */
  readonly after: boolean
  /** The field is empty: it says what there is to say. */
  readonly first: boolean
}) {
  const { dictation } = props
  // One that opened by itself is a call's.
  const { words, alone } = useSyncExternalStore(dictation.subscribe, dictation.now)
  const hints = useHints(alone)
  const end = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    // A field that is full keeps the newest words in sight, as it does the caret of who types: the
    // lines glide up (`voice.css`), and the first of them fades where it leaves.
    const field = end.current?.closest<HTMLElement>('.cm-scroller')
    if (!field || !end.current) return undefined
    showRow(field, end.current, 'nearest')
    const gone = field.scrollHeight - field.clientHeight
    field.toggleAttribute('data-voice-over', gone > end.current.offsetHeight)
    return () => field.removeAttribute('data-voice-over')
  }, [words])
  if (words.past === '' && words.words.length === 0)
    return props.first ? <VoiceHints hints={hints} /> : null
  return (
    <span className="lx-voice-words" aria-hidden="true">
      {props.after ? ' ' : null}
      {words.past === '' ? null : `${words.past} `}
      {words.words.map((word, at) => (
        <Fragment key={word.id}>
          {at > 0 ? ' ' : null}
          <span
            className="lx-voice-word"
            data-settled={word.settled ? '' : undefined}
            data-instead={word.instead ? '' : undefined}
            style={{ animationDelay: `${Math.min(word.turn, TURNS) * TURN_MS}ms` }}
          >
            {word.text}
          </span>
        </Fragment>
      ))}
      <span ref={end} className="lx-voice-end" />
    </span>
  )
}
