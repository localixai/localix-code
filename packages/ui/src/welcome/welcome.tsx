/**
 * The welcome (TERM-105, TERM-201): the first steps of Localix Code, the same in every place it is in, each step where there is
 * something to say of it: what this place does, the agents (as the steps are gone through again: a first start has just asked for
 * one), the small window over other apps, the languages a person speaks and the models they bring, remote access, and the four places. Shown once
 * after a place first reached localixd, and again at the person's word in Settings. An extension has it in its panel, a window
 * over itself (`WelcomeOver`).
 */
import type { VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import { AgentsStep } from '../first-run/agents-step.tsx'
import { RemoteStep } from '../first-run/remote-step.tsx'
import { usePageFlag } from '../flags.tsx'
import { REMOTE_FLAGS, useRemoteAccess } from '../machines/remote-access.tsx'
import { useMayBring, useVoice } from '../voice/voice-context.tsx'
import { useVoiceSetup } from '../voice/voice-setup.ts'
import { VOICE_FLAG, voiceSteps } from '../voice/voice-step.tsx'
import { Everywhere } from './everywhere.tsx'
import { ProductPicture } from './pictures.tsx'
import type { Product } from './products.ts'
import { hereStep } from './products.ts'
import { StepsDialog } from './steps-dialog.tsx'
import type { FrameStep } from './steps-frame.tsx'
import { StepsFrame, StepWords } from './steps-frame.tsx'

import { SmallWindowStep } from '../small-window/small-window-step.tsx'
import { useSmallWindow } from '../small-window/switch.ts'

/** A computer that hears nothing, for a place with no voice: its steps are not shown. */
const NO_VOICE: VoiceView = {
  engine: { at: 'absent' },
  packs: [],
  languages: [],
  microphone: false,
  speech: null,
  hears: null,
}

export interface WelcomeProps {
  readonly here: Product
  /** The page is in a browser's tab, which is none of the places. */
  readonly browser?: boolean
  readonly done: () => void
  /** Gone through once more: the agents are there to look at too. */
  readonly again?: boolean
}

/** Every step there is something to say in, in order; which they are is settled as the welcome opens, so one that is answered
 *  meanwhile does not go from under the person. */
function useSteps({ here, browser, again, done }: WelcomeProps): readonly FrameStep[] {
  const voice = useVoice()
  const mayBring = useMayBring()
  const setup = useVoiceSetup(voice?.view ?? NO_VOICE)
  const remote = useRemoteAccess()
  const small = useSmallWindow()
  const all: readonly (FrameStep | null)[] = [
    {
      id: 'here',
      view: (
        <>
          <ProductPicture product={here} size="hero" live />
          <StepWords {...hereStep(here)} />
        </>
      ),
    },
    again === true ? { id: 'agents', view: <AgentsStep leave={done} /> } : null,
    small === null ? null : { id: 'small-window', view: <SmallWindowStep on={small} /> },
    ...(voice === null || !mayBring ? [] : voiceSteps(setup)),
    remote && { id: 'remote', view: <RemoteStep remote={remote} /> },
    { id: 'everywhere', view: <Everywhere here={browser === true ? null : here} /> },
  ]
  const now = all.flatMap((step) => step ?? [])
  const [shown] = useState(() => new Set(now.map(({ id }) => id)))
  return now.filter(({ id }) => shown.has(id))
}

/** What the steps asked is answered, whichever way they were left. */
function useAnswered(done: () => void): () => void {
  const voice = usePageFlag(VOICE_FLAG)
  const remote = usePageFlag(REMOTE_FLAGS.step)
  const hears = useVoice() !== null
  const reaches = useRemoteAccess() !== null
  return () => {
    if (hears && !voice.on) voice.set(true)
    if (reaches && !remote.on) remote.set(true)
    done()
  }
}

/** In the place's own panel. */
export function Welcome(props: WelcomeProps) {
  const done = useAnswered(props.done)
  return <StepsFrame steps={useSteps({ ...props, done })} done={done} leave="Skip" end="Start" />
}

/** Over a window. */
export function WelcomeOver(props: WelcomeProps) {
  const done = useAnswered(props.done)
  return (
    <StepsDialog
      open
      name="Welcome to Localix Code"
      steps={useSteps({ ...props, done })}
      done={done}
      leave="Skip"
      end="Start"
    />
  )
}
