/**
 * Under a question that is answered aloud: what is heard, or, until something is, what to say, with
 * the microphone that is open and a press that shuts it. While nobody is listened to it is the
 * microphone alone, for who is on a call; `foot`: that stands in a line of the window's own.
 */
import { useEffect, useSyncExternalStore } from 'react'

import type { Dictate } from './dictation.ts'
import type { VoiceAnswer } from './voice-answer.ts'
import { VoiceButton } from './voice-button.tsx'
import { VoiceDone } from './voice-done.tsx'
import { VoiceHints } from './voice-hints.tsx'
import { textOf } from './words.ts'

export function VoiceAsked(props: {
  readonly voice: Dictate
  readonly asks: VoiceAnswer | null
  /** What was said last was no answer. */
  readonly missed: boolean
  readonly onCall: boolean
  readonly foot: boolean
}) {
  const { voice, asks, missed, onCall, foot } = props
  const { dictation, phase } = voice
  const heard = useSyncExternalStore(dictation.subscribe, () => textOf(dictation.now().words))
  const rests = phase === 'idle'
  const leans = asks?.leans
  useEffect(() => {
    if (heard !== '') leans?.(heard)
    // Once for each word: which card is told is the same all the while.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [heard])
  if (asks === null || (rests && (foot || !onCall))) return null
  const [first = ''] = asks.hints
  const hints = missed ? ['Didn’t catch that', ...asks.hints] : asks.hints
  return (
    <div className="lx-voice-asked">
      <span className="lx-voice-hint">
        {heard === '' && !rests ? (
          <VoiceHints key={String(missed)} hints={hints} />
        ) : (
          heard || first
        )}
      </span>
      {rests ? <VoiceButton voice={voice} /> : null}
      {rests || voice.waits() ? null : <VoiceDone voice={voice} sent={0} />}
    </div>
  )
}
