/**
 * Who answers aloud, picked by ear: a row for each voice, which plays a sentence of it, drawn as loud as it is, and fills as it is
 * heard; and one for nobody. The sentence is in the app itself, so a voice is heard before anything is downloaded.
 */
import type { VoiceSpeaker } from '@localix-code/contracts'
import { VOICE_SPEAKERS } from '@localix-code/contracts'
import type { CSSProperties, KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import type { AnswersBy } from '../lib/preferences.ts'
import { ANSWERS_BY } from '../lib/preferences.ts'
import { clipLanguage, clipOf, playClip } from './voice-clips.ts'

const WHO: { readonly [B in AnswersBy]: string } = { female: 'Woman', male: 'Man', off: 'Nobody' }

const isSpeaker = (by: AnswersBy): by is VoiceSpeaker => VOICE_SPEAKERS.some((each) => each === by)

/** One voice's sentence at a time; the row it plays in. */
function useClips(language: ReturnType<typeof clipLanguage>) {
  const [playing, setPlaying] = useState<VoiceSpeaker | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const silence = (): void => {
    stop.current?.()
    stop.current = null
    setPlaying(null)
  }
  useEffect(() => () => stop.current?.(), [])
  const play = (who: VoiceSpeaker): void => {
    const was = playing
    silence()
    if (was === who) return
    setPlaying(who)
    stop.current = playClip(who, language, () => setPlaying(null))
  }
  return { playing, play }
}

function Wave({
  who,
  language,
}: {
  readonly who: VoiceSpeaker
  readonly language: ReturnType<typeof clipLanguage>
}) {
  const { wave, seconds } = clipOf(who, language)
  return (
    <span
      className="lx-voice-wave"
      aria-hidden="true"
      style={{ '--lx-clip': `${seconds}s` } as CSSProperties}
    >
      {wave.map((loud, at) => (
        // oxlint-disable-next-line react/no-array-index-key -- a wave's parts never change places
        <i
          key={at}
          style={{ '--lx-tall': loud / 9, '--lx-part': at / wave.length } as CSSProperties}
        />
      ))}
    </span>
  )
}

export function VoicePick(props: {
  readonly by: AnswersBy
  readonly set: (by: AnswersBy) => void
  /** What the person speaks: a voice shows itself in it. */
  readonly languages: readonly string[]
}) {
  const { by, set, languages } = props
  const language = clipLanguage([...languages, ...navigator.languages])
  const { playing, play } = useClips(language)
  const place = useRef<HTMLDivElement>(null)
  // One stop of the Tab key, as a group of choices is: the arrows go through it and choose.
  const keys = (event: KeyboardEvent): void => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const next = ANSWERS_BY.at((ANSWERS_BY.indexOf(by) + step) % ANSWERS_BY.length) ?? by
    set(next)
    place.current?.querySelector<HTMLElement>(`[data-by='${next}']`)?.focus()
  }
  return (
    <div ref={place} className="lx-voice-pick" role="radiogroup" aria-label="Answers Read Aloud By">
      {ANSWERS_BY.map((each) => (
        <div key={each} className="lx-voice-who" data-playing={playing === each || undefined}>
          {isSpeaker(each) ? (
            <IconButton
              icon={playing === each ? 'stop' : 'play'}
              label={`${playing === each ? 'Stop' : 'Listen to'} the ${WHO[each]}`}
              onClick={() => play(each)}
            />
          ) : (
            <span className="lx-voice-none" aria-hidden="true">
              <Icon name="silent" />
            </span>
          )}
          <button
            type="button"
            role="radio"
            aria-checked={each === by}
            data-by={each}
            tabIndex={each === by ? 0 : -1}
            className="lx-setting"
            onKeyDown={keys}
            onClick={() => {
              feelTouch('toggle')
              set(each)
            }}
          >
            <span className="lx-setting-name">{WHO[each]}</span>
            {isSpeaker(each) ? <Wave who={each} language={language} /> : null}
            <span className="lx-voice-chosen">{each === by ? <Icon name="check" /> : null}</span>
          </button>
        </div>
      ))}
    </div>
  )
}
