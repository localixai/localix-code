/**
 * The composers' unsent words and chips, by chat: saved a moment after the last keystroke, only so
 * many kept. Parts put into a chat (`insert`) go to its composer; while none is on the screen (the
 * computer still linking, a chat opening) they wait in its draft, which the composer opens with.
 */
import type { DraftPart } from '@localix-code/contracts'

import { insertParts } from '../composer/draft-parts.ts'
import type { Draft } from '../host.tsx'
import { EMPTY_DRAFT } from '../host.tsx'

/** How long drafts wait after the last keystroke before they are saved. */
const SAVE_DELAY = 300
/** Maximum number of non-empty session drafts retained in memory and persisted storage. */
const MAX_DRAFTS = 25

function updateDrafts(
  drafts: Record<string, Draft>,
  key: string,
  draft: Draft,
): Record<string, Draft> {
  const next: Record<string, Draft> = { ...drafts }
  delete next[key]
  if (draft.text !== '' || draft.parts.length > 0) next[key] = draft
  const keys = Object.keys(next)
  if (keys.length <= MAX_DRAFTS) return next
  const trimmed: Record<string, Draft> = {}
  for (const id of keys.slice(-MAX_DRAFTS)) {
    const value = next[id]
    if (value !== undefined) trimmed[id] = value
  }
  return trimmed
}

export interface Drafts {
  readonly all: () => Readonly<Record<string, Draft>>
  readonly read: (key: string) => Draft
  readonly write: (key: string, draft: Draft) => void
  /** Puts `parts` into the chat `key`: `tell` offers them to its composer, which writes them to
   *  the draft at once; where none did, they are kept in it here. */
  readonly insert: (key: string, parts: readonly DraftPart[], tell: () => void) => void
  /** Saves now what waits to be saved. */
  readonly flush: () => void
  /** Another project's drafts in the place of these. */
  readonly replace: (next: Readonly<Record<string, Draft>>) => void
}

export function createDrafts(first: Readonly<Record<string, Draft>>, persist: () => void): Drafts {
  let drafts: Record<string, Draft> = { ...first }
  let saving: ReturnType<typeof setTimeout> | undefined
  const read = (key: string): Draft => drafts[key] ?? EMPTY_DRAFT
  return {
    all: () => drafts,
    read,
    write: (key, draft) => {
      drafts = updateDrafts(drafts, key, draft)
      clearTimeout(saving)
      saving = setTimeout(persist, SAVE_DELAY)
    },
    insert: (key, parts, tell) => {
      const before = read(key)
      tell()
      if (read(key) !== before) return
      drafts = updateDrafts(drafts, key, insertParts(before, parts))
      persist()
    },
    flush: () => {
      if (saving === undefined) return
      clearTimeout(saving)
      saving = undefined
      persist()
    },
    replace: (next) => {
      drafts = { ...next }
    },
  }
}
