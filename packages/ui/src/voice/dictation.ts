/**
 * One composer's voice as a small store beside React: the words and the loudness change many times
 * a second, and only what draws them hears of it, never the whole composer.
 */
import type { RefObject } from 'react'
import { useSyncExternalStore } from 'react'

import type { HeardWords } from './words.ts'
import { heard, NO_WORDS } from './words.ts'

/** `opening`: the microphone is asked for; `finishing`: the last words are worked out. */
export type VoicePhase = 'idle' | 'opening' | 'listening' | 'finishing'

interface Dictating {
  readonly phase: VoicePhase
  readonly words: HeardWords
  /** How likely who speaks has finished (`VoiceSaid`); null, nobody knows. */
  readonly done: number | null
  /** When the microphone opened. */
  readonly since: number | null
  /** It opened by itself, hands free (`hands-free.ts`), and nobody has asked for it. */
  readonly alone: boolean
}

const REST: Dictating = {
  phase: 'idle',
  words: NO_WORDS,
  done: null,
  since: null,
  alone: false,
}

export interface Dictation {
  readonly now: () => Dictating
  readonly subscribe: (heard: () => void) => () => void
  readonly put: (change: Partial<Dictating>) => void
  readonly hear: (settled: string, open: string, done?: number | null) => void
  readonly rest: () => void
  /** The loudness as it comes, 0 to 1: for the wave alone. */
  readonly loud: (level: number) => void
  readonly onLoud: (heard: (level: number) => void) => () => void
}

/** The voice as its composer has it (`use-dictation.ts`): how it stands, and what can be done with it. */
export interface Dictate {
  readonly dictation: Dictation
  readonly phase: VoicePhase
  /** `alone`: it opens by itself and for long, so a page sends what is said and no silence. */
  readonly start: (alone?: boolean) => void
  /** What was said goes on to its last words; before the microphone has opened that is nothing, and it is dropped. */
  readonly finish: () => void
  readonly cancel: () => void
  /** Ends it at once, and what was heard until then stays in the message. */
  readonly keep: () => void
  /** What is likely to be said just now, beside the names there are here: the answers to a question. */
  readonly expects: RefObject<readonly string[]>
  /** It was begun with no language here yet: which to bring is to be asked. */
  readonly asks: boolean
  readonly asked: () => void
  /** It opened by itself, and nothing was said yet: what is there to press is there still. */
  readonly waits: () => boolean
  /** A key while a voice is heard: Escape drops it, Enter ends it; true when it was taken. */
  readonly key: (event: KeyboardEvent) => boolean
}

/** Whether it only waits for the first word. */
export const isWaiting = ({ phase, words, alone }: Dictating): boolean =>
  alone && (phase === 'opening' || phase === 'listening') && words.words.length === 0

/** The same, drawn anew as it changes: what stands on the line gives way to a voice that speaks. */
export const useWaits = ({ dictation }: Dictate): boolean =>
  useSyncExternalStore(dictation.subscribe, () => isWaiting(dictation.now()))

/** Whether nothing was said yet: what may be said is told until then. */
export const useSilent = ({ dictation }: Dictate): boolean =>
  useSyncExternalStore(dictation.subscribe, () => dictation.now().words.words.length === 0)

export function createDictation(): Dictation {
  let state = REST
  const listeners = new Set<() => void>()
  const ears = new Set<(level: number) => void>()
  const put = (change: Partial<Dictating>): void => {
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  }
  return {
    now: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    put,
    hear: (settled, open, done = null) => put({ words: heard(state.words, settled, open), done }),
    rest: () => put(REST),
    loud: (level) => {
      for (const ear of ears) ear(level)
    },
    onLoud: (ear) => {
      ears.add(ear)
      return () => ears.delete(ear)
    },
  }
}
