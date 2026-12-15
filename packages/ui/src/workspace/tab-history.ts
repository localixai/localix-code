/**
 * A work session's tab history (⌘Y), a project's tabs listed from its ledger: each document with
 * what became of it, open or closed, the newest first: the closed ones the last closed first, then
 * the open ones the last opened first. Picked, an open one is shown, a closed one opened again in
 * front. A terminal's shell ends with its tab, so a closed terminal is no entry. Pure.
 */
import type { Doc, WorkDocs } from './docs.ts'
import { docKey, opened } from './docs.ts'

/** One entry of the history: its document, and whether it was closed. */
export interface Past {
  readonly key: string
  readonly doc: Doc
  readonly closed: boolean
}

/** The session's history, the newest first. */
export function historyOf(now: WorkDocs): readonly Past[] {
  const gone = (now.closed ?? [])
    .toReversed()
    .map((doc) => ({ key: docKey(doc), doc, closed: true }))
  const open = now.docs.toReversed().map((doc) => ({ key: docKey(doc), doc, closed: false }))
  return [...gone, ...open]
}

/** The closed document `key` opened again in front, out of the closed ones. */
export function reopenedOf(now: WorkDocs, key: string): WorkDocs {
  const doc = now.closed?.find((each) => docKey(each) === key)
  if (doc === undefined) return now
  const closed = (now.closed ?? []).filter((each) => docKey(each) !== key)
  const { closed: _, ...rest } = opened(now, doc)
  return closed.length === 0 ? rest : { ...rest, closed }
}
