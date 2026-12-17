/**
 * The project's new work session: the chat not sent yet (`sessionOf` a route with none) and what it
 * has open beside it. It holds something while its composer has words or chips or a document is
 * open in it; then the side keeps its row while another chat is in front, so nothing typed or
 * opened there is lost from sight. A chat started from it takes its documents, as the work
 * session it was becomes that chat's (docs/windows.md, Work sessions).
 */
import { createContext, useContext } from 'react'

import type { Draft } from '../host.tsx'
import type { DocsStore } from './docs-store.ts'
import type { Doc } from './docs.ts'
import { NEW_WORK } from './route.ts'

export { NEW_WORK }

/** The composer's key of the new session's unsent words: kept across a reload, never sent. */
export const NEW_CHAT_DRAFT = 'draft'

/** A composer's draft with nothing typed and nothing attached. */
export const blankDraft = (draft: Draft): boolean =>
  draft.text.trim() === '' && draft.parts.length === 0

/** Whether the new session holds unsent words or chips (`draft`) or an open document. */
export function newWorkHolds(draft: Draft, docs: DocsStore): boolean {
  return !blankDraft(draft) || docs.get(NEW_WORK).docs.length > 0
}

/**
 * The new session's documents become the started `session`'s, and the new session is left empty.
 * A session that already has documents keeps its own.
 */
export function adoptNewWork(docs: DocsStore, session: string): void {
  const taken = docs.get(NEW_WORK)
  if (taken.docs.length === 0 || docs.get(session).docs.length > 0) return
  docs.change(session, () => taken)
  docs.remove(NEW_WORK)
}

/** The window's new session: what it holds, and hooks for promotion and session removal. */
export interface NewWork {
  readonly holds: boolean
  /** Open documents currently held by the new session (terminals, pages, files). */
  readonly docs: readonly Doc[]
  /** The session started from it exists: it takes what the new session had open. */
  readonly launched: (session: string) => void
  /** A session was deleted: its persisted documents are cleaned up. */
  readonly removed: (session: string) => void
}

export const NewWorkContext = createContext<NewWork | null>(null)

/** The window's new session, where the chat is drawn inside one. */
export const useNewWork = (): NewWork | null => useContext(NewWorkContext)
