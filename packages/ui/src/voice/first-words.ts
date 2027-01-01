/**
 * The first words, spoken in the step that waits for the languages (`step-words.tsx`): the microphone opens at a press and a
 * pause ends it, as on a call. What was heard is shown there and goes to nobody; why nothing was heard is said there too.
 */
import type { VoiceEnd } from '@localix-code/contracts'
import { useRef, useState } from 'react'

import type { MessageField } from '../composer/field/message-field.ts'
import { useByHand } from './by-hand.ts'
import type { Dictate } from './dictation.ts'
import { usePause } from './pause.ts'
import type { Heeds } from './use-dictation.ts'
import { useDictation } from './use-dictation.ts'

/** What came of the last try. */
type Tried =
  | { readonly is: 'nothing' }
  | { readonly is: 'heard'; readonly text: string }
  /** Somebody spoke, or something sounded, and no word came of it. */
  | { readonly is: 'missed' }
  | { readonly is: 'fell'; readonly why: VoiceEnd }

const NOTHING = () => undefined
const NO_NAMES = () => []
const FRESH: Tried = { is: 'nothing' }

export interface FirstWords {
  /** The step it is, by what is drawn of it. */
  readonly setPlace: (node: Element | null) => void
  readonly voice: Dictate
  readonly tried: Tried
  readonly speak: () => void
}

export function useFirstWords(): FirstWords {
  const [tried, setTried] = useState<Tried>(FRESH)
  const said: Heeds['said'] = useRef((text) => {
    setTried(text.trim() === '' ? { is: 'missed' } : { is: 'heard', text })
    return 'taken'
  })
  const fell = useRef((why: VoiceEnd): boolean => {
    setTried({ is: 'fell', why })
    return true
  })
  const voice = useDictation(useRef<MessageField>(null), NOTHING, NO_NAMES, { said, fell })
  usePause(voice, true)
  const [place, setPlace] = useState<Element | null>(null)
  useByHand(voice, true, place)
  return {
    setPlace,
    voice,
    tried,
    speak: () => {
      setTried(FRESH)
      voice.start()
    },
  }
}
