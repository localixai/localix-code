/**
 * Voice as it is asked, in one way wherever that is (TERM-201): the languages, then the models they bring. Two of the first steps
 * (`welcome/welcome.tsx`), and by themselves over the window: where the microphone is pressed with no language yet, and where one
 * is added in Settings. The download goes on by itself, so the steps can be left at any moment; left open, they say when the
 * first word can be spoken.
 */
import type { VoiceView } from '@localix-code/contracts'
import { useState } from 'react'

import { useSlots } from '../slots.tsx'
import { StepsDialog } from '../welcome/steps-dialog.tsx'
import type { FrameStep } from '../welcome/steps-frame.tsx'
import { StepWords } from '../welcome/steps-frame.tsx'
import { megabytes } from './languages.ts'
import { LanguagesStep } from './step-languages.tsx'
import { ModelsStep } from './step-models.tsx'
import { useVoice } from './voice-context.tsx'
import type { VoiceSetup } from './voice-setup.ts'
import { useVoiceSetup } from './voice-setup.ts'

/** The flag that marks voice asked, for every client of the computer. */
export const VOICE_FLAG = 'voice-step'

const READY =
  'Press the microphone in the message field and speak. The wave beside it begins a call: you speak, and the answer is read to you.'

/** The two steps, as they stand among others. */
export const voiceSteps = (setup: VoiceSetup): readonly FrameStep[] => [
  {
    id: 'languages',
    view: <LanguagesStep setup={setup} />,
    // With no language there are no models to speak of.
    ...(setup.chosen.length === 0 ? { on: { label: 'Without Voice', by: 2 } } : {}),
  },
  {
    id: 'models',
    view: <ModelsStep setup={setup} />,
    on: setup.comes
      ? {}
      : {
          act: setup.bring,
          ...(setup.size > 0 ? { label: `Download ${megabytes(setup.size)}` } : {}),
        },
  },
]

const Ready = ({ words }: { readonly words: string }) => (
  <StepWords title="Voice Is Ready" lead={words} />
)

function Asking({ view, close }: { readonly view: VoiceView; readonly close: () => void }) {
  const ready = useSlots().small?.ready ?? READY
  const setup = useVoiceSetup(view)
  const [asked, setAsked] = useState(false)
  const [languages, models] = voiceSteps(setup)
  if (languages === undefined || models === undefined) return null
  const isReady = asked && !setup.comes && setup.size === 0 && view.languages.length > 0
  const last: FrameStep = isReady
    ? { id: 'models', view: <Ready words={ready} />, on: { label: 'Done' } }
    : setup.comes
      ? { ...models, on: { label: 'Continue in Background' } }
      : {
          ...models,
          stays: setup.size > 0,
          on: {
            ...models.on,
            act: () => {
              setup.bring()
              setAsked(true)
            },
          },
        }
  return (
    <StepsDialog
      open
      name="Languages You Speak"
      steps={[{ ...languages, on: { off: setup.chosen.length === 0 } }, last]}
      done={close}
      leave="Not Now"
      end="Done"
    />
  )
}

/** Both by themselves, over the window. */
export function VoiceDialog(props: { readonly open: boolean; readonly close: () => void }) {
  const here = useVoice()
  return here !== null && props.open ? <Asking view={here.view} close={props.close} /> : null
}
