/**
 * The voice that answers on a call, in Settings: a woman's or a man's, one download for both, and where it stands.
 */
import type { VoiceSpeech, VoiceView } from '@localix-code/contracts'
import { SettingsSection } from '@localix-code/ui-kit'

import { Button } from '../controls/button.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { useHost } from '../host.tsx'
import { setPreference, usePreferences } from '../lib/preferences.ts'
import { brought, megabytes } from './languages.ts'
import { useMayBring } from './voice-context.tsx'
import { FAULTS } from './voice-faults.ts'
import { VoicePick } from './voice-pick.tsx'

function saysOf(speech: VoiceSpeech): string {
  if (speech.state.at === 'coming') return `Downloading, ${brought(speech)}.`
  if (speech.state.at === 'failed') return FAULTS[speech.state.why]
  return 'The beginning of each answer is read to you.'
}

export function AnswersSection({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const { answersBy } = usePreferences()
  const mayBring = useMayBring()
  const { speech } = view
  if (speech === null) return null
  const { state } = speech
  const isAway = state.at === 'absent' || state.at === 'failed'
  // There is no voice to choose, and none to bring.
  if (isAway && !mayBring) return null
  return (
    <SettingsSection
      title="Answers on a Call"
      description={saysOf(speech)}
      actions={
        isAway ? (
          <Button onClick={() => host.post({ type: 'voice.speech', on: true })}>
            {state.at === 'failed' ? 'Try Again' : `Download ${megabytes(speech.size)}`}
          </Button>
        ) : null
      }
    >
      <VoicePick
        by={answersBy}
        set={(by) => setPreference('answersBy', by)}
        languages={view.languages}
      />
      {state.at === 'coming' ? (
        <ProgressBar share={state.got / state.size} label="Downloading the voice for answers" />
      ) : null}
    </SettingsSection>
  )
}
