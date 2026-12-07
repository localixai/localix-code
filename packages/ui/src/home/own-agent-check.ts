/**
 * What the form that adds an agent by its command decides from what was typed: the intent to send,
 * or why it cannot be sent yet; nothing when a field is still empty. Pure, so each case is a test.
 */
import type { HarnessView, Intent } from '@localix-code/contracts'
import { commandWords, ownAgentId } from '@localix-code/contracts'

export interface OwnAgentCheck {
  /** The intent Add sends, or null while it may not. */
  readonly intent: Extract<Intent, { type: 'agent.define' }> | null
  /** Why it may not be added as typed, or null. */
  readonly why: string | null
}

export function checkOwnAgent(
  name: string,
  line: string,
  harnesses: readonly HarnessView[],
  installing: boolean,
): OwnAgentCheck {
  const title = name.trim()
  if (title === '' || line.trim() === '') return { intent: null, why: null }
  const id = ownAgentId(title)
  if (id === null) return { intent: null, why: 'The name needs a letter or a digit.' }
  const argv = commandWords(line)
  if (argv === null) return { intent: null, why: 'A quote in the command is left open.' }
  if (harnesses.some((harness) => harness.id === id)) {
    return { intent: null, why: `An agent with the id ${id} is here already.` }
  }
  // The daemon adds one agent at a time; the button waits for the one being added.
  if (installing) return { intent: null, why: null }
  return { intent: { type: 'agent.define', id, name: title, argv }, why: null }
}
