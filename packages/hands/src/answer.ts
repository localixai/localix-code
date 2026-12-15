/**
 * An action's `Done` as the `window` tool answers it, the same in every host: its report and page
 * as one text, with the picture when there is one; steps that stopped at one that missed are the
 * agent's to read as an error.
 */
import type { WindowAnswer } from '@localix-code/runtime'

import type { Done } from './interact.ts'

/** A call's report and page, as one text. */
const doneText = (done: Done): string =>
  [done.report, done.state ?? ''].filter((part) => part.trim() !== '').join('\n\n')

/** A call's `Done` as the tool answers it: its text, and a picture when there is one. */
const answerOf = (done: Done): WindowAnswer =>
  done.shot === undefined ? doneText(done) : { text: doneText(done), images: [done.shot] }

/** Action `action`'s answer: steps that missed one are an `Error` with what they did. */
export function answered(action: string, done: Done): WindowAnswer {
  if (action === 'steps' && done.missed) throw new Error(doneText(done))
  return answerOf(done)
}
