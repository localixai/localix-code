/**
 * A sentence by each voice, heard before anything is on the computer: how loud it is along the way, to draw it, how long it lasts,
 * and its sound, which is read as somebody first listens (`voice-sounds.ts`).
 */
import type { VoiceSpeaker } from '@localix-code/contracts'

export interface Clip {
  /** How loud each part of it is, 1 to 9. */
  readonly wave: readonly number[]
  readonly seconds: number
}

const clip = (wave: string, seconds: number): Clip => ({ wave: Array.from(wave, Number), seconds })

/** "Done. The tests pass, and only the sign-in on the phone is left to check." and the same in Russian. */
const CLIPS = {
  female: {
    en: clip('9875116345135422197654277765367555122511', 4.17),
    ru: clip('6977631158355737644664277852174827527641', 3.62),
  },
  male: {
    en: clip('9831115272252221168665287664176363123511', 4.24),
    ru: clip('4965311149254744853576186751149354515311', 3.61),
  },
} as const satisfies { readonly [S in VoiceSpeaker]: Readonly<Record<string, Clip>> }

type ClipLanguage = keyof (typeof CLIPS)['female']

/** The language a voice shows itself in: the person's, where there is a sentence in it, else English. */
export const clipLanguage = (languages: readonly string[]): ClipLanguage => {
  const first = languages.map((tag) => tag.toLowerCase().split('-')[0])
  return first.find((code): code is ClipLanguage => code === 'en' || code === 'ru') ?? 'en'
}

export const clipOf = (who: VoiceSpeaker, language: ClipLanguage): Clip => CLIPS[who][language]

/** Plays it; `over` once it was heard, or cannot be. The returned call silences it. */
export function playClip(who: VoiceSpeaker, language: ClipLanguage, over: () => void): () => void {
  const context = new AudioContext()
  void context.resume()
  let isOver = false
  const stop = (): void => {
    if (isOver) return
    isOver = true
    void context.close()
  }
  const ends = (): void => {
    if (isOver) return
    stop()
    over()
  }
  const plays = async (): Promise<void> => {
    const { VOICE_SOUNDS } = await import('./voice-sounds.ts')
    const bytes = Uint8Array.from(
      atob(VOICE_SOUNDS[who][language]),
      (sign) => sign.codePointAt(0) ?? 0,
    )
    const buffer = await context.decodeAudioData(bytes.buffer)
    if (isOver) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.addEventListener('ended', ends)
    source.start()
  }
  plays().catch(ends)
  return stop
}
