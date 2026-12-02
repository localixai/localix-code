/**
 * A queued prompt back as a draft, to edit it before it goes: its words as text, files and
 * folders as their chips, a snippet as the selection it was read from (read again when sent),
 * an image as itself. Context the editor gathered at send (problems, a terminal, a diff, a chat)
 * has no chip to come back as, so a prompt with it cannot be taken back: null. Pure.
 */
import type { DraftPart, PromptPart } from '@localix-code/contracts'

const BACK: {
  readonly [K in PromptPart['kind']]: (part: Extract<PromptPart, { kind: K }>) => DraftPart | null
} = {
  text: (part) => ({ kind: 'text', text: part.text }),
  file: (part) => ({ kind: 'ref', ref: { kind: 'file', path: part.path, lines: part.lines } }),
  folder: (part) => ({ kind: 'ref', ref: { kind: 'folder', path: part.path } }),
  snippet: (part) => ({
    kind: 'ref',
    ref: { kind: 'selection', path: part.path, lines: part.lines },
  }),
  context: () => null,
  image: (part) => ({ kind: 'image', mime: part.mime, data: part.data, name: part.name }),
}

/** The prompt's parts as a draft's; null when one of them cannot come back. */
export function draftOf(parts: readonly PromptPart[]): DraftPart[] | null {
  const back: DraftPart[] = []
  for (const part of parts) {
    const made = (BACK[part.kind] as (part: PromptPart) => DraftPart | null)(part)
    if (!made) return null
    back.push(made)
  }
  return back
}
