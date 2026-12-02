/**
 * Prompts the agent suggests for what to say next, as a row of quiet chips over an empty composer
 * between turns. A click sends the suggestion as the person's prompt.
 */
import type { SessionId } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'
import { motion } from 'motion/react'

import { useHost } from '../host.tsx'
import { MOTION } from '../motion/transitions.ts'

export function PromptSuggestions({
  session,
  suggestions,
}: {
  readonly session: SessionId
  readonly suggestions: readonly string[]
}) {
  const host = useHost()
  const send = (text: string) => {
    const key = promptKey(crypto.randomUUID())
    if (key) host.post({ type: 'prompt', session, key, parts: [{ kind: 'text', text }] })
  }
  return (
    <div className="lx-prompt-suggestions" role="group" aria-label="Suggested prompts">
      {suggestions.map((text, index) => (
        <motion.button
          key={text}
          type="button"
          className="lx-suggestion"
          title={text}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...MOTION.item, delay: index * 0.04 }}
          onClick={() => send(text)}
        >
          {text}
        </motion.button>
      ))}
    </div>
  )
}
