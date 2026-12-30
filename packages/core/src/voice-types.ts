/**
 * What the state keeps of the voices pages began (`voice.ts`), and the calls made for them.
 */
import type { ViewId, VoiceIntent } from '@localix-code/contracts'

/** One voice a page began. */
export interface VoiceRun {
  readonly page: ViewId
  /** localixd's name for it; null until it answers. */
  readonly voice: string | null
  /** Sound that came before the name, and whether the person was done by then. */
  readonly held: readonly string[]
  readonly finishing: boolean
  /** What it is to begin with, once the voice before it is over; null, localixd was asked for it. */
  readonly waits: Extract<VoiceIntent, { type: 'voice.start' }> | null
  /** Its page let it go before it had a name: it is cancelled as the name comes. */
  readonly left: boolean
}

/** The text localixd says for a page: one, as a person hears one. */
export interface Saying {
  readonly page: ViewId
  /** The page's own id of it. */
  readonly id: string
  /** localixd's name for it; null until it answers. */
  readonly voice: string | null
}

export type VoiceTag =
  | { readonly kind: 'voices' }
  | { readonly kind: 'voiceStart'; readonly id: string }
  | { readonly kind: 'voiceFinish'; readonly id: string }
  | { readonly kind: 'voiceCancel' }
  | { readonly kind: 'voiceSay'; readonly id: string }
