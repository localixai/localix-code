/**
 * The composer's one button while a voice is heard: a press ends it and leaves the words in the
 * message. The voice is drawn in the
 * button itself (`voice-bars.tsx`), so a person sees they are heard; nothing else on the line shows.
 * Escape drops the voice.
 */
import { useEffect, useRef } from 'react'

import { SendButton } from '../composer/send-button.tsx'
import type { VoicePhase } from './dictation.ts'
import type { Dictate } from './dictation.ts'
import { useSilent } from './dictation.ts'
import { ripples } from './voice-bars.tsx'

const SAYS: { readonly [P in VoicePhase]: string } = {
  idle: '',
  opening: 'Opening the microphone',
  listening: 'Listening',
  finishing: 'Finishing',
}

export function VoiceDone({ voice, sent }: { readonly voice: Dictate; readonly sent: number }) {
  const { dictation, phase, finish } = voice
  const silent = useSilent(voice)
  const place = useRef<HTMLSpanElement>(null)
  useEffect(() => dictation.onLoud(ripples(() => place.current)), [dictation])
  return (
    <span
      ref={place}
      className="lx-voice-done"
      data-phase={phase}
      data-silent={silent || undefined}
    >
      <span role="status" aria-label={SAYS[phase]} />
      <SendButton
        stop={false}
        queues={false}
        ready={phase === 'listening'}
        sent={sent}
        press={finish}
        says="Done (Enter)"
        face="voice"
      />
    </span>
  )
}
