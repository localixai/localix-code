/**
 * The voice that answers on a call as it is chosen and as it comes: Settings' section, and what the first run says of its download.
 * The two voices are one download, which comes as either is chosen; until then nobody answers, whatever was chosen elsewhere.
 */
import type { VoiceSpeech, VoiceView } from '@localix-code/contracts'
import { SettingsSection } from '@localix-code/ui-kit'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { useHost } from '../host.tsx'
import type { AnswersBy } from '../lib/preferences.ts'
import { setPreference, usePreferences } from '../lib/preferences.ts'
import { brought, megabytes } from './languages.ts'
import { FAULTS } from './voice-faults.ts'
import { VoicePick } from './voice-pick.tsx'

const isWanted = ({ state }: VoiceSpeech): boolean => state.at === 'ready' || state.at === 'coming'

export const speechComing = (view: VoiceView): VoiceSpeech | null =>
  view.speech?.state.at === 'coming' ? view.speech : null

/** Bytes the choice brings. */
export const speechToBring = (view: VoiceView, by: AnswersBy): number =>
  view.speech === null || by === 'off' || isWanted(view.speech) ? 0 : view.speech.size

function saysOf(speech: VoiceSpeech, by: AnswersBy): string {
  const { state, size } = speech
  if (state.at === 'coming') return `Downloading, ${brought(speech)}.`
  if (state.at === 'failed') return FAULTS[state.why]
  if (state.at === 'absent' && by === 'off')
    return `The beginning of each answer is read to you. Both voices are one download, ${megabytes(size)}.`
  return 'The beginning of each answer is read to you, in its own language.'
}

/** Settings' section. */
export function AnswersSection({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const { answersBy } = usePreferences()
  const { speech } = view
  if (speech === null) return null
  const by = isWanted(speech) ? answersBy : 'off'
  const set = (chosen: AnswersBy): void => {
    setPreference('answersBy', chosen)
    if (chosen !== 'off' && !isWanted(speech)) host.post({ type: 'voice.speech', on: true })
  }
  return (
    <SettingsSection title="Answers on a Call" description={saysOf(speech, by)}>
      <VoicePick by={by} set={set} languages={view.languages} />
      {speech.state.at === 'coming' ? (
        <ProgressBar
          share={speech.state.got / speech.state.size}
          label="Downloading the voice for answers"
        />
      ) : null}
    </SettingsSection>
  )
}

/** The two voices on their way. */
export function SpeechComing({ view }: { readonly view: VoiceView }) {
  const speech = speechComing(view)
  if (speech?.state.at !== 'coming') return null
  const { got, size } = speech.state
  return (
    <div className="lx-voice-coming">
      <span className="lx-voice-coming-words">
        <span>Voice for Answers</span>
        <span className="lx-voice-bytes">{brought(speech)}</span>
      </span>
      <ProgressBar share={got / size} label="Downloading the voice for answers" />
    </div>
  )
}
