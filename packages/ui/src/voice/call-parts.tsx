/**
 * What a call is drawn of, in its session (`call-strip.tsx`) and as its card over other apps (`call-card.tsx`): the voice as
 * a light from below and five lines, how long it lasts, hold and the end, the same in both.
 */
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { IconButton } from '../controls/button.tsx'
import { askSettings } from '../home/settings-at.ts'
import { useClock } from '../motion/use-clock.ts'
import { useSlots } from '../slots.tsx'
import type { Call } from './call.ts'
import { canSpeak } from './aloud.ts'
import { endCall, holdCall, silenceCall, talked } from './call.ts'
import type { Dictation } from './dictation.ts'
import { ripples, VoiceBars } from './voice-bars.tsx'
import { useVoice } from './voice-context.tsx'

/** What goes on in it: the microphone is open, the agent works, or the call is on hold. */
export type CallPhase = 'listens' | 'works' | 'held'

const SECOND_MS = 1000

const two = (part: number): string => String(part).padStart(2, '0')

export function clockOf(ms: number): string {
  const seconds = Math.floor(ms / SECOND_MS)
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`
}

const Clock = ({ call }: { readonly call: Call }) => (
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
        icon="silent"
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

export function CallVoice(props: {
  readonly className: string
  readonly call: Call
  readonly phase: CallPhase
  /** The voice of its session; none, nothing is heard. */
  readonly dictation: Dictation | null
  /** One line, or two, of what goes on. */
  readonly says: string
  /** Whose it is, before the words. */
  readonly lead?: ReactNode
  /** What a press on the words does. */
  readonly open?: () => void
  readonly children: ReactNode
}) {
  const { className, call, phase, dictation, says, lead, open, children } = props
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => dictation?.onLoud(ripples(() => place.current)), [dictation])
  const words = (
    <>
      <span className="lx-call-line" role="status">
        {says}
      </span>
      <span className="lx-call-under">
        <VoiceBars />
        <Clock call={call} />
      </span>
    </>
  )
  return (
    <div
      ref={place}
      className={`lx-call ${className}`}
      role="group"
      aria-label="Call"
      data-phase={phase}
    >
      {lead}
      {open === undefined ? (
        <span className="lx-call-says">{words}</span>
      ) : (
        <button type="button" className="lx-call-says" title="Show the session" onClick={open}>
          {words}
        </button>
      )}
      {children}
    </div>
  )
}
