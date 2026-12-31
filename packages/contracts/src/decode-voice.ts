/**
 * Voice across the bridge, decoded at each edge: the page's acts, spread into the page's intent
 * decoders, and what the host says of a voice.
 */
import type { Decoder } from './decode.ts'
import { array, boolean, fields, literal, number, oneOf, string, tagged, orNull } from './decode.ts'
import type { VoiceIntent, VoiceSaid } from './voice.ts'
import { VOICE_ENDS, VOICE_SOURCES, VOICE_SPEAKERS } from './voice.ts'

export const VOICE_INTENTS: {
  readonly [T in VoiceIntent['type']]: Decoder<Extract<VoiceIntent, { type: T }>>
} = {
  'voice.add': fields({ type: literal('voice.add'), pack: string, languages: array(string) }),
  'voice.remove': fields({ type: literal('voice.remove'), pack: string }),
  'voice.languages': fields({ type: literal('voice.languages'), languages: array(string) }),
  'voice.start': fields({
    type: literal('voice.start'),
    id: string,
    source: oneOf(VOICE_SOURCES),
    phrases: array(string),
  }),
  'voice.audio': fields({ type: literal('voice.audio'), id: string, data: string }),
  'voice.finish': fields({ type: literal('voice.finish'), id: string }),
  'voice.cancel': fields({ type: literal('voice.cancel'), id: string }),
  'voice.speech': fields({ type: literal('voice.speech'), on: boolean }),
  'voice.say': fields({
    type: literal('voice.say'),
    id: string,
    text: string,
    speaker: oneOf(VOICE_SPEAKERS),
    language: string,
  }),
  'voice.hush': fields({ type: literal('voice.hush'), id: string }),
}

export const voiceSaid: Decoder<VoiceSaid> = tagged<'at', VoiceSaid>('at', {
  heard: fields({
    at: literal('heard'),
    settled: string,
    open: string,
    level: number,
    done: orNull(number),
  }),
  finished: fields({ at: literal('finished'), text: string }),
  ended: fields({ at: literal('ended'), why: oneOf(VOICE_ENDS) }),
  spoke: fields({ at: literal('spoke'), data: string }),
  spoken: fields({ at: literal('spoken'), failed: boolean }),
})
