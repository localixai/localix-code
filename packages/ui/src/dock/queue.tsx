/**
 * Prompts sent while a turn ran, waiting to go when it ends, in the composer's top: one row each
 * with its first words. The queue is localixd's, so every page shows the same one and each press
 * here asks for a change of it. The first can be sent now (the running turn is stopped for it), and
 * with two or more waiting, merged with the rest into one message; any can be taken back into the
 * field to edit (when all it carries can come back) or out of the queue. A prompt localixd has not
 * said it has yet is a row with nothing to press. When the queue waits for the person, a line says
 * why, with Resume.
 */
import type {
  HeldReason,
  PromptPart,
  QueuedPrompt,
  QueuedState,
  SessionView,
} from '@localix-code/contracts'
import { AnimatePresence, motion } from 'motion/react'

import { IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { basename } from '../lib/paths.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { MOTION } from '../motion/transitions.ts'

function preview(parts: readonly PromptPart[]): string {
  const text = parts.flatMap((part) => ('text' in part ? [part.text] : [])).join(' ')
  if (text.trim()) return text.replace(/\s+/g, ' ').trim()
  const first = parts[0]
  if (first && 'path' in first) return basename(first.path)
  return parts.length > 0 ? 'An image' : ''
}

/**
 * What a prompt's state means here: whether anything can be asked of it, whether it may have been
 * sent already, which is then the person's to decide on by itself, and whether it can be merged.
 */
const STATES: {
  readonly [S in QueuedState]: {
    readonly here: boolean
    readonly unsure: boolean
    readonly merges: boolean
  }
} = {
  waiting: { here: true, unsure: false, merges: true },
  unsure: { here: true, unsure: true, merges: false },
  putting: { here: false, unsure: false, merges: false },
}

const HELD: Readonly<Record<HeldReason, string>> = {
  cancelled: 'Paused after the stop',
  error: 'Paused after the turn failed',
  restarted: 'Paused after the service restarted',
}

/** Why the queue waits; of a first prompt that may have gone already, that alone, as it is what
 *  the person decides on. */
function heldWords(reason: HeldReason, first: QueuedPrompt | undefined): string {
  return first && STATES[first.state].unsure ? 'Paused: the first may have been sent' : HELD[reason]
}

function Row(props: {
  readonly session: SessionView
  readonly prompt: QueuedPrompt
  readonly first: boolean
}) {
  const { session, prompt, first } = props
  const host = useHost()
  const at = { session: session.id, key: prompt.key }
  const here = STATES[prompt.state].here
  const merges = session.queue.length > 1 && session.queue.every((one) => STATES[one.state].merges)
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
        {first && here ? (
          <IconButton
            icon="arrow-up"
            size="sm"
            label="Send now"
            className="lx-queue-now"
            onClick={() => host.post({ type: 'queue.now', ...at })}
          />
        ) : null}
        {first && merges ? (
          <IconButton
            icon="merge"
            size="sm"
            label="Merge into one message"
            onClick={() =>
              host.post({ type: 'queue.merge', session: session.id, key: newPromptKey() })
            }
          />
        ) : null}
        {prompt.editable ? (
          <IconButton
            icon="edit"
            size="sm"
            label="Edit"
            onClick={() => host.post({ type: 'queue.edit', ...at })}
          />
        ) : null}
        {here ? (
          <IconButton
            icon="cross"
            size="sm"
            label="Remove from queue"
            onClick={() => host.post({ type: 'queue.remove', ...at })}
          />
        ) : null}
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
          <span>{heldWords(session.queueHeld, session.queue[0])}</span>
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
