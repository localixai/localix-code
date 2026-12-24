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

/** `drafts` with `key`'s made `draft`, the last of them; one that holds nothing is let go. */
function updateDrafts(
  drafts: Readonly<Record<string, Draft>>,
  key: string,
  draft: Draft,
): Record<string, Draft> {
  const next = Object.entries(drafts).filter(([id]) => id !== key)
  if (draft.text !== '' || draft.parts.length > 0) next.push([key, draft])
  return Object.fromEntries(next.slice(-MAX_DRAFTS))
}

export interface Drafts {
  readonly all: () => Readonly<Record<string, Draft>>
  readonly read: (key: string) => Draft
  readonly write: (key: string, draft: Draft) => void
  /** Puts `parts` into the chat `key`: `offer` offers them to its composer, which writes them to
   *  the draft at once; where none did, they are kept in it here. */
  readonly insert: (key: string, parts: readonly DraftPart[], offer: () => void) => void
  /** Calls `heard` at each change of a draft; the returned call stops it. */
  readonly follow: (heard: () => void) => () => void
  /** Saves now what waits to be saved. */
  readonly flush: () => void
  /** Another project's drafts in the place of these. */
  readonly replace: (next: Readonly<Record<string, Draft>>) => void
}

export function createDrafts(first: Readonly<Record<string, Draft>>, persist: () => void): Drafts {
  let drafts: Record<string, Draft> = { ...first }
  let saving: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }
  const read = (key: string): Draft => drafts[key] ?? EMPTY_DRAFT
  return {
    all: () => drafts,
    read,
    write: (key, draft) => {
      drafts = updateDrafts(drafts, key, draft)
      clearTimeout(saving)
      saving = setTimeout(persist, SAVE_DELAY)
      tell()
    },
    follow: (heard) => {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    insert: (key, parts, offer) => {
      const before = read(key)
      offer()
      if (read(key) !== before) return
      drafts = updateDrafts(drafts, key, insertParts(before, parts))
      persist()
      tell()
    },
    flush: () => {
      if (saving === undefined) return
      clearTimeout(saving)
      saving = undefined
      persist()
    },
    replace: (next) => {
      drafts = { ...next }
      tell()
    },
  }
}
