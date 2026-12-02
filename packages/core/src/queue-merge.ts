/**
 * Merging the queue: every waiting prompt as one, in the first one's place. The words of each, in
 * order, with a blank line between them, as one text part first; then every other part (a file,
 * a folder, a snippet, a context, a picture) once, in the order it first came.
 */
import type { PromptPart, SessionId } from '@localix-code/contracts'

import type { Tx } from './tx.ts'
import { meta } from './tx.ts'

/** A part's words when it is the person's own text (a snippet or a context also has text). */
const wordsOf = (part: PromptPart): string | null =>
  'text' in part && !('label' in part) ? part.text : null

/** The parts of prompts merged into one prompt's. */
function mergedParts(prompts: readonly (readonly PromptPart[])[]): readonly PromptPart[] {
  const words = prompts
    .map((parts) =>
      parts
        .flatMap((part) => wordsOf(part) ?? [])
        .join('')
        .trim(),
    )
    .filter((text) => text !== '')
  const seen = new Set<string>()
  const rest = prompts.flat().filter((part) => {
    if (wordsOf(part) !== null) return false
    const id = JSON.stringify(part)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
  if (words.length === 0) return rest
  return [{ kind: 'text', text: words.join('\n\n') }, ...rest]
}

/** The session's queue as one prompt under the first's key; one prompt or none stays as it is. */
export function onQueueMerge(tx: Tx, session: SessionId): void {
  const view = tx.state.view.open[session]
  const [first] = view?.queue ?? []
  if (!view || !first || view.queue.length < 2) return
  const parts = mergedParts(view.queue.map((queued) => queued.parts))
  meta(tx, session, { queue: [{ key: first.key, parts }] })
}
