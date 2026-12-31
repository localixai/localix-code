/**
 * What the state keeps of the voices pages began (`voice.ts`), and the calls made for them.
 */
import type { ViewId, VoiceIntent, VoiceStand } from '@localix-code/contracts'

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

/** How each that a page asked to be brought stands, by its pack's id, until localixd says it itself (`voice-brings.ts`). */
export type Brings = Readonly<Record<string, VoiceStand>>

export type VoiceTag =
  | { readonly kind: 'voices' }
  /** A pack or the voice for answers was asked for (`voice-brings.ts`). */
  | { readonly kind: 'voiceBring'; readonly what: string }
  | { readonly kind: 'voiceChange'; readonly refused: string }
  | { readonly kind: 'voiceStart'; readonly id: string }
  | { readonly kind: 'voiceFinish'; readonly id: string }
  | { readonly kind: 'voiceCancel' }
  | { readonly kind: 'voiceSay'; readonly id: string }
