/**
 * Prompts sent while a turn ran, waiting to go when it ends: each a quiet line with its first
 * words and a button that takes it back out of the queue.
 */
import type { PromptPart, QueuedPrompt, SessionId } from '@localix-acp/contracts'
import { AnimatePresence, motion } from 'motion/react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { basename } from '../lib/paths.ts'
import { MOTION } from '../motion/transitions.ts'

function preview(parts: readonly PromptPart[]): string {
  const text = parts.flatMap((part) => ('text' in part ? [part.text] : [])).join(' ')
  if (text.trim()) return text.replace(/\s+/g, ' ').trim()
  const first = parts[0]
  if (first && 'path' in first) return basename(first.path)
  return parts.length > 0 ? 'An image' : ''
}

export function Queue({
  session,
  queue,
}: {
  readonly session: SessionId
  readonly queue: readonly QueuedPrompt[]
}) {
  const host = useHost()
  return (
    <ul className="lx-queue" aria-label="Queued prompts">
      <AnimatePresence initial={false}>
        {queue.map((prompt) => (
          <motion.li
            key={prompt.key}
            className="lx-queue-row"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={MOTION.item}
          >
            <div className="lx-queue-inner">
              <Icon name="list" size={12} className="lx-queue-mark" />
              <span className="lx-queue-label">Queued</span>
              <span className="lx-queue-text">{preview(prompt.parts)}</span>
              <IconButton
                icon="cross"
                size="sm"
                label="Remove from queue"
                onClick={() => host.post({ type: 'queue.remove', session, key: prompt.key })}
              />
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  )
}
