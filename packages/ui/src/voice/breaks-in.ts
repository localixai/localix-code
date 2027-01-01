/**
 * What is said on a call while the agent works or its answer is heard: whoever speaks is listened to, and the agent gives way. The
 * first word hushes the answer, a few words end the work, sooner than the sentence is over; and all of it is the next
 * message. An "uh-huh" is none, nor is the answer itself, come back from the speakers. Pure.
 */
import { bare, isInterjection, isTowardCommand, lessInterjections, stopIn } from './spoken-words.ts'

/** So many words are no slip of the microphone's: the work ends, though more is to come. */
const ENOUGH = 3

/** `answer`: what is being said aloud; empty, nothing is. Whether the microphone may only have heard that. */
const isEcho = (text: string, answer: string): boolean =>
  answer !== '' && ` ${bare(answer)} `.includes(` ${bare(text)} `)

/** What has been said so far does: nothing yet, it hushes the answer, or it ends the work too. */
export function breaksSoFar(text: string, answer: string): 'nothing' | 'hush' | 'end' {
  const said = lessInterjections(text)
  if (said === '' || isEcho(said, answer) || isTowardCommand(said)) return 'nothing'
  return bare(said).split(' ').length >= ENOUGH ? 'end' : 'hush'
}

/** What a whole utterance comes to: the next message, empty where it only stops; null, it was not for the agent. */
export function brokeIn(text: string, answer: string): { readonly next: string } | null {
  const stop = stopIn(text)
  if (stop !== null) return { next: stop.rest }
  return isInterjection(text) || isEcho(text, answer) ? null : { next: text.trim() }
}
