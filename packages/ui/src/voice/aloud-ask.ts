/**
 * What an agent is told on a call whose answers are heard: only the beginning of an answer is said (`aloud-words.ts`).
 */
import { preferences } from '../lib/preferences.ts'
import { callNow } from './call.ts'

export const ALOUD_ASK =
  'They are on a call, and the beginning of your answer is read aloud to them. Begin it with one or two short sentences in plain words that say what matters, in their language: no code, file names, version numbers or marks there. Whatever else is worth reading follows after.'

/** Whether the answers of that session are heard. */
export function isHeardAloud(session: string | null): boolean {
  const call = callNow()
  return (
    call !== null &&
    call.session === session &&
    call.silent !== true &&
    preferences().answersBy !== 'off'
  )
}
