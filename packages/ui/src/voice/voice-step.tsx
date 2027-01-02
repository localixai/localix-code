/**
 * Voice as it is asked, in one way wherever that is (TERM-201): the languages, then the models they bring, then the person's first
 * words. Three of the first steps (`welcome/welcome.tsx`), and by themselves over the window: where the microphone is pressed with
 * no language yet, and where one is added in Settings. The download goes on by itself, so the steps can be left at any moment; left
 * open, they are where the first word is spoken.
 */
import type { VoiceView } from '@localix-code/contracts'

import { StepsDialog } from '../welcome/steps-dialog.tsx'
import type { FrameStep } from '../welcome/steps-frame.tsx'
import { megabytes } from './languages.ts'
import { LanguagesStep } from './step-languages.tsx'
import { ModelsStep } from './step-models.tsx'
import { WordsStep } from './step-words.tsx'
import { useVoice } from './voice-context.tsx'
import type { VoiceSetup } from './voice-setup.ts'
import { useVoiceSetup } from './voice-setup.ts'

/** The flag that marks voice asked, for every client of the computer. */
export const VOICE_FLAG = 'voice-step'

/** The three steps, as they stand among others. */
export const voiceSteps = (setup: VoiceSetup): readonly FrameStep[] => [
  {
    id: 'languages',
    view: <LanguagesStep setup={setup} />,
    // With no language there are no models to speak of, and nobody to hear.
    ...(setup.chosen.length === 0 ? { on: { label: 'Without Voice', by: 3 } } : {}),
  },
  {
    id: 'models',
    view: <ModelsStep setup={setup} />,
    on: {
      act: setup.bring,
      ...(setup.size > 0 ? { label: `Download ${megabytes(setup.size)}` } : {}),
    },
  },
  {
    id: 'words',
    view: <WordsStep setup={setup} />,
    // Until they have spoken, speaking is what the step is for.
    on: { quiet: setup.stands.at !== 'coming' && !setup.isHeard },
  },
]

/** Which of them it opens on: the languages, or, where they are chosen already, the first words. */
export type VoiceAt = 'languages' | 'words'

function Asking(props: {
  readonly view: VoiceView
  readonly at: VoiceAt
  readonly close: () => void
}) {
  const setup = useVoiceSetup(props.view)
  const steps = voiceSteps(setup).map((step): FrameStep => {
    if (step.id === 'languages') return { ...step, on: { off: setup.chosen.length === 0 } }
    if (step.id === 'words' && setup.stands.at === 'coming')
      return { ...step, on: { label: 'Continue in Background' } }
    return step
  })
  return (
    <StepsDialog
      open
      name="Languages You Speak"
      steps={steps}
      from={props.at === 'words' ? steps.length - 1 : 0}
      done={props.close}
      leave="Not Now"
      end="Done"
    />
  )
}

/** They by themselves, over the window. */
export function VoiceDialog(props: {
  readonly open: boolean
  readonly at?: VoiceAt
  readonly close: () => void
}) {
  const here = useVoice()
  return here !== null && props.open ? (
    <Asking view={here.view} at={props.at ?? 'languages'} close={props.close} />
  ) : null
}
