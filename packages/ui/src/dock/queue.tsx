/**
 * Prompts sent while a turn ran, waiting to go when it ends, in the composer's top: one row each
 * with its first words. The first can be sent now (the running turn is stopped for it), and with
 * two or more waiting, merged with the rest into one message (`queue-merge.ts` in the core); any can
 * be taken back into the field to edit (when all it carries can come back, `queue-draft.ts`) or
 * out of the queue. When a stop held the queue, a line says so, with Resume.
 */
import type { PromptPart, QueuedPrompt, SessionView } from '@localix-code/contracts'
import { AnimatePresence, motion } from 'motion/react'

import { useComposerNow } from '../composer/composer-handle.tsx'
import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { basename } from '../lib/paths.ts'
import { draftOf } from '../lib/queue-draft.ts'
import { MOTION } from '../motion/transitions.ts'

function preview(parts: readonly PromptPart[]): string {
  const text = parts.flatMap((part) => ('text' in part ? [part.text] : [])).join(' ')
  if (text.trim()) return text.replace(/\s+/g, ' ').trim()
  const first = parts[0]
  if (first && 'path' in first) return basename(first.path)
  return parts.length > 0 ? 'An image' : ''
}

function Row(props: {
  readonly session: SessionView
  readonly prompt: QueuedPrompt
  readonly first: boolean
}) {
  const { session, prompt, first } = props
  const host = useHost()
  const composer = useComposerNow()
  const back = draftOf(prompt.parts)
  const remove = () => host.post({ type: 'queue.remove', session: session.id, key: prompt.key })
  return (
    <motion.li
      className="lx-queue-row"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={MOTION.item}
    >
      <div className="lx-queue-inner">
        <Icon name="list" size={12} className="lx-queue-mark" />
        <span className="lx-queue-text" title={preview(prompt.parts)}>
          {preview(prompt.parts)}
        </span>
        {first ? (
          <IconButton
            icon="arrow-up"
            size="sm"
            label="Send now"
            className="lx-queue-now"
            onClick={() => host.post({ type: 'queue.now', session: session.id, key: prompt.key })}
          />
        ) : null}
        {first && session.queue.length > 1 ? (
          <IconButton
            icon="merge"
            size="sm"
            label="Merge into one message"
            onClick={() => host.post({ type: 'queue.merge', session: session.id })}
          />
        ) : null}
        {back ? (
          <IconButton
            icon="edit"
            size="sm"
            label="Edit"
            onClick={() => {
              remove()
              composer()?.restore(back)
            }}
          />
        ) : null}
        <IconButton icon="cross" size="sm" label="Remove from queue" onClick={remove} />
      </div>
    </motion.li>
  )
}

export function Queue({ session }: { readonly session: SessionView }) {
  const host = useHost()
  if (session.queue.length === 0) return null
  return (
    <section className="lx-queue" aria-label="Queued prompts">
      {session.queueHeld ? (
        <div className="lx-queue-held" role="status">
          <Icon name="stop" size={12} />
          <span>Paused after the stop</span>
          <button
            type="button"
            className="lx-link-button"
            onClick={() => host.post({ type: 'queue.resume', session: session.id })}
          >
            Resume
          </button>
        </div>
      ) : null}
      <ul className="lx-queue-rows">
        <AnimatePresence initial={false}>
          {session.queue.map((prompt, index) => (
            <Row key={prompt.key} session={session} prompt={prompt} first={index === 0} />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  )
}
