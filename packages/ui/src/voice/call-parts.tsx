/**
 * What a call is drawn of in its session (`call-strip.tsx`): the voice as a light from below and five lines, how long it lasts, hold and the end. Over
 * other apps the shelf has it (`shelf/shelf-live.tsx`), by the same phases and the same clock.
 */
import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'

import { IconButton } from '../controls/button.tsx'
import { askSettings } from '../workspace/settings-at.ts'
import { useClock } from '../motion/use-clock.ts'
import { useSlots } from '../slots.tsx'
import type { Call } from './call.ts'
import { canSpeak } from './aloud.ts'
import { endCall, holdCall, quiet, silenceCall, talked } from './call.ts'
import type { Dictation } from './dictation.ts'
import { ripples, VoiceBars } from './voice-bars.tsx'
import { useVoice } from './voice-context.tsx'
import { textOf } from './words.ts'

/** The field already shows the listening prompt in an open chat. An idle microphone is not a listening one. */
const WORDS = {
  held: 'On hold',
  speaks: 'Speaking…',
  listens: 'On a call',
  works: 'Working…',
  ready: 'On a call',
} as const
const NEVER = () => () => undefined

export function phaseOf(call: Call, busy: boolean, listening: boolean): keyof typeof WORDS {
  if (call.held) return 'held'
  if (call.speech) return 'speaks'
  if (busy) return 'works'
  return listening ? 'listens' : 'ready'
}

const SECOND_MS = 1000

const two = (part: number): string => String(part).padStart(2, '0')

export function clockOf(ms: number): string {
  const seconds = Math.floor(ms / SECOND_MS)
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`
}

export const CallClock = ({ call }: { readonly call: Call }) => (
  <time className="lx-call-clock">{clockOf(talked(call, useClock(!call.held)))}</time>
)

export const CallHold = ({ held }: { readonly held: boolean }) => (
  <IconButton
    icon={held ? 'mic' : 'pause'}
    label={held ? 'Go On' : 'Hold the Call'}
    onClick={() => holdCall(!held)}
  />
)

/** Whether the answers are heard, always in sight where the computer can speak: a call is never silent for a reason nobody sees.
 *  Where the voice is not here yet, a press leads to it. */
export function CallSound({ silent }: { readonly silent: boolean }) {
  const view = useVoice()?.view
  const { small } = useSlots()
  if (!view?.speech) return null
  if (!canSpeak(view))
    return (
      <IconButton
        icon="download"
        label="Get the Voice for Answers"
        onClick={small?.settings ?? (() => askSettings('voice'))}
      />
    )
  return (
    <IconButton
      icon={silent ? 'silent' : 'sound'}
      label={silent ? 'Hear the Answers' : 'Mute the Answers'}
      onClick={() => silenceCall(!silent)}
    />
  )
}

export const CallEnd = () => (
  <IconButton icon="call" className="lx-call-end" label="Hang Up" onClick={endCall} />
)

/** Whether the microphone of a call is open, and what it hears just now. */
export function useVoiceOf(dictation: Dictation | null): {
  readonly isListening: boolean
  readonly words: string
} {
  const subscribe = dictation?.subscribe ?? NEVER
  const isListening = useSyncExternalStore(subscribe, () => dictation?.now().phase === 'listening')
  const words = useSyncExternalStore(subscribe, () =>
    dictation === null ? '' : textOf(dictation.now().words),
  )
  return useMemo(() => ({ isListening, words }), [isListening, words])
}

export function CallVoice(props: {
  readonly className: string
  readonly call: Call
  readonly busy: boolean
  /** The voice of its session; none, nothing is heard. */
  readonly dictation: Dictation | null
  readonly children: ReactNode
}) {
  const { className, call, busy, dictation, children } = props
  const speech = call.speech
  const { isListening } = useVoiceOf(dictation)
  const phase = phaseOf(call, busy, isListening)
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => dictation?.onLoud(ripples(() => place.current)), [dictation])
  return (
    <div
      ref={place}
      className={`lx-call ${className}`}
      role="group"
      aria-label="Call"
      data-phase={phase}
    >
      <span className="lx-call-says">
        <span className="lx-call-line" role="status" dir="auto">
          {WORDS[phase]}
        </span>
        <span className="lx-call-under">
          <VoiceBars />
          <CallClock call={call} />
        </span>
      </span>
      {speech ? (
        <IconButton icon="stop" label="Stop Speaking" onClick={() => quiet(speech)} />
      ) : null}
      {children}
    </div>
  )
}
