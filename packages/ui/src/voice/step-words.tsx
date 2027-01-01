/**
 * The first words: as soon as the computer hears one of the languages the person says something right here and sees it written, so
 * the system's question about the microphone, and one that hears nothing, are met here and not in the middle of a message. Until
 * then the step says how far the languages have come. The voice for answers may still be on its way: nobody waits for that.
 * Everything keeps its place from one state to the next (`voice.css`): only the words, the button and what is under it change.
 */
import { SettingsRow } from '@localix-code/ui-kit'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { Button } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { RollingWords } from '../motion/rolling-words.tsx'
import { useSlots } from '../slots.tsx'
import { allowWing, useWing } from '../wing/wing-on.ts'
import { came, takesTelling } from './comes-later.ts'
import { Coming } from './coming.tsx'
import type { Dictate } from './dictation.ts'
import { useSilent } from './dictation.ts'
import type { FirstWords } from './first-words.ts'
import { useFirstWords } from './first-words.ts'
import { LiveWords } from './live-words.tsx'
import { ripples, VoiceBars } from './voice-bars.tsx'
import { wordsOf } from './voice-ends.ts'
import { FAULTS } from './voice-faults.ts'
import type { VoiceSetup } from './voice-setup.ts'

/** The title, and what stands under it: a sentence of ours, or the person's own words. */
type Face = readonly [title: string, says: string]

const COMING: Face = [
  'Your Languages Are Coming',
  'In a moment you can say your first words here. You need not wait: it goes on by itself.',
]
const READY: Face = [
  'Say Something',
  'Speak as you would to your agent. It is only a try, and nothing is sent.',
]
const MISSED: Face = ['Didn’t Catch That', 'Say it once more, a little closer to the microphone.']
const LISTENS: Face = ['Listening…', 'Take your time. A pause ends it.']
const HEARD = 'Your Voice Works'

/** The two ways to speak, each by the button that begins it. */
const WAYS: readonly (readonly [icon: IconName, name: string, what: string])[] = [
  ['mic', 'Speak', 'Under the message field: it writes down what you say.'],
  ['wave', 'Call', 'Beside it: talk, pause to send, and hear the answers.'],
]

const Ways = () => (
  <div className="lx-steps-rows">
    {WAYS.map(([icon, name, what]) => (
      <SettingsRow
        key={name}
        label={
          <span className="lx-steps-agent">
            <Icon name={icon} />
            {name}
          </span>
        }
        hint={what}
      >
        {null}
      </SettingsRow>
    ))}
  </div>
)

const isLive = ({ phase }: Pick<Dictate, 'phase'>): boolean =>
  phase === 'listening' || phase === 'finishing'

/** What the step says until there are words of the person's own. */
function faceOf({ stands }: VoiceSetup, { voice, tried }: FirstWords): Face {
  if (stands.at === 'coming') return COMING
  if (stands.at === 'failed') return ['Your Languages Did Not Come', FAULTS[stands.why]]
  if (isLive(voice)) return LISTENS
  if (tried.is === 'fell') return wordsOf(tried.why)
  return tried.is === 'missed' ? MISSED : READY
}

/** The voice, drawn as in the message's own button, large enough to be the step's picture. */
function Voice({ dictation, phase }: Pick<Dictate, 'dictation' | 'phase'>) {
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => dictation.onLoud(ripples(() => place.current)), [dictation])
  return (
    <div ref={place} className="lx-voice-hero" data-phase={phase}>
      <VoiceBars />
    </div>
  )
}

/** Its one act: to speak, to end that, or, where nothing came or the microphone is refused, to mend it. One button, so the keyboard
 *  stays on it; its words do not roll, for each time it is another act. */
function Acts({ setup, words }: { readonly setup: VoiceSetup; readonly words: FirstWords }) {
  const { stands, bring } = setup
  const { voice, tried, speak } = words
  const canAllow = useWing() !== null
  if (stands.at === 'coming') return null
  if (stands.at === 'failed')
    return (
      <Button look="ink" onClick={bring}>
        Try Again
      </Button>
    )
  if (voice.phase !== 'idle')
    return (
      <Button onClick={voice.finish}>
        <span>Stop</span>
      </Button>
    )
  const isRefused = tried.is === 'fell' && tried.why === 'microphone-refused' && canAllow
  return (
    <>
      {isRefused ? (
        <Button look="ink" onClick={() => allowWing('hears')}>
          Allow…
        </Button>
      ) : null}
      <Button look={isRefused || tried.is === 'heard' ? 'quiet' : 'ink'} icon="mic" onClick={speak}>
        <span>{tried.is === 'nothing' ? 'Speak' : 'Speak Again'}</span>
      </Button>
    </>
  )
}

export function WordsStep({ setup }: { readonly setup: VoiceSetup }) {
  const { view, stands, setHeard } = setup
  const words = useFirstWords()
  const { voice, tried } = words
  const ready = useSlots().small?.ready
  const isSilent = useSilent(voice)
  const isHeard = voice.phase === 'idle' && tried.is === 'heard'
  useEffect(() => {
    // Said here: nobody is to be told of it again.
    takesTelling(stands.at)
    if (stands.at === 'ready') came()
  }, [stands.at])
  useEffect(() => setHeard(isHeard), [isHeard, setHeard])
  const [title, sentence] = faceOf(setup, words)
  // The person's own words take the sentence's place, as they come and as they were heard.
  const own: ReactNode =
    isLive(voice) && !isSilent ? (
      <LiveWords dictation={voice.dictation} after={false} first={false} />
    ) : isHeard ? (
      `“${tried.text}”`
    ) : null
  return (
    <div ref={words.setPlace} className="lx-voice-try">
      <Voice dictation={voice.dictation} phase={voice.phase} />
      <h1 id="lx-welcome-title" className="lx-welcome-title">
        <RollingWords>{isHeard ? HEARD : title}</RollingWords>
      </h1>
      <p
        key={own === null ? sentence : 'own'}
        className={own === null ? 'lx-welcome-lead' : 'lx-voice-said'}
        role="status"
      >
        {own ?? sentence}
      </p>
      <div className="lx-voice-acts">
        <Acts setup={setup} words={words} />
      </div>
      <div className="lx-voice-welcome">
        {!isHeard ? (
          <Coming view={view} />
        ) : ready === undefined ? (
          <Ways />
        ) : (
          <p className="lx-quiet">{ready}</p>
        )}
      </div>
    </div>
  )
}
