/**
 * Who answers aloud on a call: a woman, a man or nobody. The same row in Settings and where a language is first asked for. The
 * two voices are one download, which comes as either is chosen; until then nobody answers, whatever was chosen elsewhere.
 */
import type { VoiceSpeech, VoiceView } from '@localix-code/contracts'
import { SettingsRow, SettingsSection } from '@localix-code/ui-kit'
import { useId } from 'react'

import { Button } from '../controls/button.tsx'
import { PickField } from '../controls/fields.tsx'
import { ProgressBar } from '../controls/progress-bar.tsx'
import { Choice } from '../home/settings-controls.tsx'
import { useHost } from '../host.tsx'
import type { AnswersBy } from '../lib/preferences.ts'
import { ANSWERS_BY, setPreference, usePreferences } from '../lib/preferences.ts'
import { useSpeaks } from './aloud.ts'
import { brought, megabytes } from './languages.ts'
import { FAULTS } from './voice-faults.ts'

const WHO: { readonly [B in AnswersBy]: string } = {
  female: 'A Woman',
  male: 'A Man',
  off: 'Nobody',
}
const CHOICES = ANSWERS_BY.map((by) => [by, WHO[by]] as const)

/** What a voice says of itself, in the languages most here speak; in the others it is English. */
const SAMPLES: Readonly<Record<string, string>> = {
  en: 'Done. The tests pass, and only the sign-in on the phone is left to check.',
  ru: 'Готово. Тесты прошли, осталось проверить вход на телефоне.',
}

const isWanted = ({ state }: VoiceSpeech): boolean => state.at === 'ready' || state.at === 'coming'

export const speechComing = (view: VoiceView): VoiceSpeech | null =>
  view.speech?.state.at === 'coming' ? view.speech : null

/** Bytes the choice brings. */
export const speechToBring = (view: VoiceView, by: AnswersBy): number =>
  view.speech === null || by === 'off' || isWanted(view.speech) ? 0 : view.speech.size

function hintOf(speech: VoiceSpeech): string {
  const { state, size } = speech
  if (state.at === 'coming') return `Downloading, ${brought(speech)}`
  if (state.at === 'failed') return FAULTS[state.why]
  return state.at === 'ready'
    ? 'The beginning of each answer, in its own language.'
    : `The beginning of each answer. Both voices are ${megabytes(size)}.`
}

/** Settings' row, with a word of the voice to hear. */
export function AnswersSection({ view }: { readonly view: VoiceView }) {
  const host = useHost()
  const { answersBy } = usePreferences()
  const { speaks, say, hush } = useSpeaks()
  const { speech } = view
  if (speech === null) return null
  const by = isWanted(speech) ? answersBy : 'off'
  const set = (next: string): void => {
    const chosen = ANSWERS_BY.find((each) => each === next) ?? 'off'
    hush()
    setPreference('answersBy', chosen)
    if (chosen !== 'off' && !isWanted(speech)) host.post({ type: 'voice.speech', on: true })
  }
  const sample = view.languages.map((code) => SAMPLES[code]).find(Boolean) ?? SAMPLES['en'] ?? ''
  return (
    <SettingsSection title="Answers on a Call">
      <Choice
        title="Read Aloud By"
        note={hintOf(speech)}
        value={by}
        initial={by}
        choices={CHOICES}
        set={set}
      />
      {speech.state.at === 'ready' && by !== 'off' ? (
        <SettingsRow label="How It Sounds" inline>
          <Button onClick={() => (speaks ? hush() : say(sample))}>
            {speaks ? 'Stop' : 'Listen'}
          </Button>
        </SettingsRow>
      ) : null}
    </SettingsSection>
  )
}

/** The same choice before anything is here. */
export function AnswersPick(props: {
  readonly view: VoiceView
  readonly by: AnswersBy
  readonly set: (by: AnswersBy) => void
}) {
  const id = useId()
  if (props.view.speech === null) return null
  return (
    <div className="lx-voice-choice">
      <SettingsRow label="Answers Read Aloud By" labelFor={id} inline>
        <PickField
          id={id}
          value={props.by}
          choices={CHOICES}
          set={(next) => props.set(ANSWERS_BY.find((each) => each === next) ?? 'off')}
        />
      </SettingsRow>
    </div>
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
