/**
 * The question an agent wants put to the person before what it does in this call (`asks`): what cannot be taken
 * back waits for their yes, and which act that is the agent knows, not a list of words.
 */
import { planActs } from './controls.ts'
import type { PagePort } from './page.ts'

/** What the person is asked before the call's one act: their yes is to that alone, so it has no other. */
export function asking(page: PagePort, input: Readonly<Record<string, unknown>>): void {
  const question = input['asks']
  if (question === undefined) return page.asks?.(null)
  if (typeof question !== 'string' || question.trim() === '')
    throw new Error('`asks` is the question to the person, in words: nothing was done')
  if (page.asks === undefined) throw new Error('nobody is asked here: nothing was done')
  const written = [input['type'], input['keys']].filter((one) => one !== undefined).length
  if (planActs(input).length + written !== 1)
    throw new Error(
      'a step that `asks` does one thing: put the others in `steps` before it; nothing was done',
    )
  // On one line: what follows it in the question is told by the page, never by the agent.
  page.asks(question.replaceAll(/\s+/g, ' ').trim())
}
