/**
 * What an agent is told on a call whose answers are heard: only the beginning of an answer is said (`aloud-words.ts`).
 */
import type { VoiceView } from '@localix-code/contracts'

import { canSpeak } from './aloud.ts'
import { callNow } from './call.ts'

export const ALOUD_ASK =
  'They are on a call, and the beginning of your answer is read aloud to them. Begin it with one or two short sentences in plain words that say what matters, in their language: no code, file names, version numbers or marks there. Whatever else is worth reading follows after.'

/** Whether the answers of that session are heard: on its call, not muted, by a computer that has the voice. */
export function isHeardAloud(session: string | null, voice: VoiceView | null): boolean {
  const call = callNow()
  return canSpeak(voice) && call !== null && call.session === session && call.silent !== true
}
