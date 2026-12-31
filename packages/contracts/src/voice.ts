/**
 * Speaking a message (TERM-201): which languages the computer can hear, as localixd keeps them for
 * every client, and one voice from its first sound to its final words. The computer turns speech
 * into text, so a phone, an editor and a browser all speak through the one it is connected to.
 */

/** Why the computer could not bring a language, or a voice ended by itself. */
export const VOICE_FAULTS = ['offline', 'damaged', 'space', 'unsupported', 'broken'] as const
export type VoiceFault = (typeof VOICE_FAULTS)[number]

/** Why something of voice has not come; `refused`, this device may not add to the computer, or a person there said no;
 *  `stopped`, localixd began anew in the middle of it. */
export type VoiceMissing = VoiceFault | 'refused' | 'stopped'

/** Why a voice ended with no words. */
export const VOICE_ENDS = [
  ...VOICE_FAULTS,
  'silent',
  'microphone-refused',
  'no-microphone',
  'too-long',
] as const
export type VoiceEnd = (typeof VOICE_ENDS)[number]

/** How something the computer downloads stands. */
export type VoiceStand =
  | { readonly at: 'absent' }
  | { readonly at: 'coming'; readonly got: number; readonly size: number }
  | { readonly at: 'ready' }
  | { readonly at: 'failed'; readonly why: VoiceMissing }

export interface VoiceLanguage {
  readonly code: string
  /** Its English name. */
  readonly name: string
}

/** Languages that come together in one download. */
export interface VoicePack {
  readonly id: string
  readonly languages: readonly VoiceLanguage[]
  /** Bytes to download. */
  readonly size: number
  readonly state: VoiceStand
}

export interface VoiceView {
  readonly engine: VoiceStand
  readonly packs: readonly VoicePack[]
  /** The languages the person speaks, by code: the one heard is found among them. */
  readonly languages: readonly string[]
  /** The computer can record with its own microphone, for a page that is given none. */
  readonly microphone: boolean
  /** What it answers aloud with; null, it cannot speak. */
  readonly speech: VoiceSpeech | null
  /** What the packs are of; null, an older localixd does not say. */
  readonly hears: VoiceModel | null
}

/** A model the computer works with, as its makers say of it. */
export interface VoiceModel {
  readonly name: string
  readonly maker: string
  readonly license: string
  /** Where it is given out, and downloaded from. */
  readonly page: string
}

/** What the computer speaks with: one download, a woman's voice and a man's. */
export interface VoiceSpeech {
  readonly size: number
  readonly state: VoiceStand
  /** The languages it speaks well, by code. */
  readonly languages: readonly string[]
  readonly model: VoiceModel | null
}

export const VOICE_SPEAKERS = ['female', 'male'] as const
export type VoiceSpeaker = (typeof VOICE_SPEAKERS)[number]

/** Who records a voice: the page, or the computer itself. */
export const VOICE_SOURCES = ['client', 'machine'] as const
export type VoiceSource = (typeof VOICE_SOURCES)[number]

/** What the computer says of one voice, by the id its page gave it. */
export type VoiceSaid =
  | {
      readonly at: 'heard'
      /** Words that only grow. */
      readonly settled: string
      /** Words after them that may still change. */
      readonly open: string
      /** How loud it is, 0 to 1, where the computer records. */
      readonly level: number
      /** How likely who speaks has finished, 0 to 1, told in the silence after them; null, they speak, or the computer
       *  cannot tell it of their language. */
      readonly done: number | null
    }
  | { readonly at: 'finished'; readonly text: string }
  | { readonly at: 'ended'; readonly why: VoiceEnd }
  /** The next sound of a text the page had it say: mono, 44.1 kHz, 16-bit little-endian, in base64. */
  | { readonly at: 'spoke'; readonly data: string }
  /** That was all of it; `failed`, it could not be said, or not to its end. */
  | { readonly at: 'spoken'; readonly failed: boolean }

export const VOICE_INTENT_NAMES = [
  'voice.add',
  'voice.remove',
  'voice.languages',
  'voice.start',
  'voice.audio',
  'voice.finish',
  'voice.cancel',
  'voice.speech',
  'voice.say',
  'voice.hush',
] as const

export type VoiceIntent =
  /** Bring a pack, and speak `languages` of it once it is there. */
  | { readonly type: 'voice.add'; readonly pack: string; readonly languages: readonly string[] }
  | { readonly type: 'voice.remove'; readonly pack: string }
  | { readonly type: 'voice.languages'; readonly languages: readonly string[] }
  /** Begin a voice under an id of the page's own; `phrases` are names likely to be said. */
  | {
      readonly type: 'voice.start'
      readonly id: string
      readonly source: VoiceSource
      readonly phrases: readonly string[]
    }
  /** Its sound: mono, 16 kHz, 16-bit little-endian, in base64. */
  | { readonly type: 'voice.audio'; readonly id: string; readonly data: string }
  | { readonly type: 'voice.finish'; readonly id: string }
  | { readonly type: 'voice.cancel'; readonly id: string }
  /** Bring what it speaks with, or delete it. */
  | { readonly type: 'voice.speech'; readonly on: boolean }
  /** Say a text under an id of the page's own, in place of any it says. */
  | {
      readonly type: 'voice.say'
      readonly id: string
      readonly text: string
      readonly speaker: VoiceSpeaker
      readonly language: string
    }
  | { readonly type: 'voice.hush'; readonly id: string }
