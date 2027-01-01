/**
 * The voice of the window over other apps, as its talk knows it (`spot-talk.ts`): that one is heard in
 * its field, that the key which calls the window is held to speak, and why a voice ended by itself.
 * What is heard is the composer's own (`voice/use-dictation.ts`).
 */
import { callNow, holdCall, shrinkCall } from '../../voice/call.ts'
import type { Dictate } from '../../voice/dictation.ts'
import type { Fell } from '../../voice/voice-ends.ts'
import type { Later } from './spot-session.ts'
import type { SpotState } from './spot-state.ts'

/** Why it ended stands so long in the window's line; what the person can mend stays. */
const FELL_MS = 6000

/** How to speak to the window; `keys`: what calls it, empty where the person took that off. */
export const readyWords = (keys: string): string =>
  keys === ''
    ? 'Press the microphone and speak.'
    : `Hold ${keys} in any app and speak, or press the microphone here.`

/** Left on a call, the window is the call's card, over the same app, which has the keys again as the card is drawn
 *  (`spot-window.tsx`); false, there is no call. */
export function shrinks({ stage }: SpotState): boolean {
  if (callNow() === null || stage !== 'open') return false
  shrinkCall(true)
  return true
}

export type Spoken = Pick<Dictate, 'dictation' | 'finish' | 'cancel' | 'keep' | 'waits'>

export class SpotVoice {
  private voice: Spoken | null = null
  private falls = 0

  constructor(
    private readonly wait: Later,
    private readonly set: (next: Pick<Partial<SpotState>, 'speaks' | 'held' | 'fell'>) => void,
  ) {}

  /** The one that is heard now; null, nobody speaks. */
  readonly now = (): Spoken | null => this.voice

  /** Somebody speaks, or is on a call: one that opened by itself and only waits is no voice yet. */
  readonly speaks = (): boolean =>
    callNow() !== null || (this.voice !== null && !this.voice.waits())

  readonly heard = (voice: Spoken | null): void => {
    this.voice = voice
    this.set(voice === null ? { speaks: false } : { speaks: true, fell: null })
  }

  readonly fell = (why: Fell): void => {
    const last = (this.falls += 1)
    this.set({ fell: why })
    if (why === 'microphone-refused') return
    this.wait(() => {
      if (last === this.falls) this.set({ fell: null })
    }, FELL_MS)
  }

  /** The window is left: what was heard until now stays in the message. */
  keep(): void {
    this.voice?.keep()
    this.voice = null
  }

  /** The window is out of sight till it is asked for: a call waits as long, for nobody is heard by what they cannot see. */
  hides(): void {
    this.keep()
    holdCall(true)
  }
}
