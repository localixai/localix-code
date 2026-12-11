/**
 * A file edited in a tab, as the desktop editor keeps it (`apps/desktop/src/editor/page.ts`),
 * sans I/O so every client's editor follows the same rules: the text is the person's until they
 * save it; a text they did not touch follows the disk; one they did stays theirs, and the disk's
 * change is told with Reload and Keep Mine; a file gone keeps its text, to be saved again; a save
 * is sent once, against the disk's hash the text was based on (null: the file is written anew).
 */

/** What a notice offers, each a button under its words; none shuts it but its own press. */
export type NoticeAction = 'reload' | 'keep' | 'save' | 'retry'

export interface Notice {
  readonly words: string
  readonly actions: readonly NoticeAction[]
}

export interface Draft {
  /** The text as the disk holds it, and its hash (null once the file went). */
  readonly disk: string
  readonly hash: string | null
  /** The text in the editor. */
  readonly text: string
  /** The text sent to be saved and not yet answered. */
  readonly sending: string | null
  readonly gone: boolean
  readonly notice: Notice | null
}

const CHANGED: Notice = { words: 'This file changed on disk.', actions: ['reload', 'keep'] }
const GONE: Notice = { words: 'This file was deleted or moved.', actions: ['save'] }

export const opened = (text: string, hash: string): Draft => ({
  disk: text,
  hash,
  text,
  sending: null,
  gone: false,
  notice: null,
})

/** Whether the text is the person's own: it differs from the disk's, or the file went. */
export const dirty = (draft: Draft): boolean => draft.gone || draft.text !== draft.disk

/** The person typed: the text is theirs; a question about the disk stays until answered. */
export const edited = (draft: Draft, text: string): Draft => ({ ...draft, text })

/** A save to send, and the draft that waits for its answer; null while one is out or nothing
 * is the person's to save. */
export function saving(draft: Draft): {
  readonly draft: Draft
  readonly send: { readonly text: string; readonly base: string | null }
} | null {
  if (draft.sending !== null || !dirty(draft)) return null
  return {
    draft: { ...draft, sending: draft.text, notice: null },
    send: { text: draft.text, base: draft.gone ? null : draft.hash },
  }
}

/** A save kept: what was sent is the disk's now; what was typed since stays the person's. */
export function saved(draft: Draft, hash: string): Draft {
  if (draft.sending === null) return draft
  return { ...draft, disk: draft.sending, hash, sending: null, gone: false, notice: null }
}

/** A save refused: the disk moved under it (asked as a change on disk is), or why not. */
export function refused(
  draft: Draft,
  why: { readonly conflict: true } | { readonly why: string },
): Draft {
  const notice: Notice =
    'conflict' in why ? CHANGED : { words: `Could not save: ${why.why}.`, actions: ['retry'] }
  return { ...draft, sending: null, notice }
}

/** The disk changed under the file: a clean text follows it, a typed one stays and is asked
 * about, unless the disk came to the typed text. */
export function diskChanged(draft: Draft, text: string, hash: string): Draft {
  const clean = !dirty(draft)
  const next = { ...draft, disk: text, hash, gone: false }
  if (clean) return { ...next, text, notice: null }
  return { ...next, notice: next.text === text ? null : CHANGED }
}

/** The file went from the disk: the text stays, to be saved again. */
export const diskGone = (draft: Draft): Draft => ({ ...draft, gone: true, notice: GONE })

/** Reload: the disk's text replaces the person's. */
export const reload = (draft: Draft): Draft => ({ ...draft, text: draft.disk, notice: null })

/** Keep Mine: the person's text stays, and a save writes it over the disk's. */
export const keep = (draft: Draft): Draft => ({ ...draft, notice: null })

/** The one stretch where `now` differs from `was`, as a change of `was`: an editor applies it so
 * the cursor and what was not touched stay where they are. */
export function spliceOf(was: string, now: string) {
  let from = 0
  const most = Math.min(was.length, now.length)
  while (from < most && was.charCodeAt(from) === now.charCodeAt(from)) from += 1
  let endWas = was.length
  let endNow = now.length
  while (
    endWas > from &&
    endNow > from &&
    was.charCodeAt(endWas - 1) === now.charCodeAt(endNow - 1)
  ) {
    endWas -= 1
    endNow -= 1
  }
  return { from, to: endWas, insert: now.slice(from, endNow) }
}
