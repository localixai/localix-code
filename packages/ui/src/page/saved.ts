/**
 * What a host kept of the page (`Saved`: its route and drafts), read back as the page starts:
 * null when it is none, and chips a page of an older shape saved are dropped.
 */
import type { Draft } from '../host.tsx'
import type { Saved } from './store.ts'

/** Chips a draft keeps across a reload; a state saved by an older page may hold other parts. */
const CHIP_KINDS: ReadonlySet<unknown> = new Set(['ref', 'image'])

function cleanDraft(draft: Draft): Draft {
  const parts = Array.isArray(draft.parts) ? draft.parts : []
  return {
    text: typeof draft.text === 'string' ? draft.text : '',
    parts: parts.filter((part: { readonly kind?: unknown }) => CHIP_KINDS.has(part.kind)),
  }
}

export function savedState(raw: unknown): Saved | null {
  if (typeof raw !== 'object' || raw === null || !('route' in raw) || !('drafts' in raw))
    return null
  const saved = raw as Saved
  const drafts = Object.fromEntries(
    Object.entries(saved.drafts).map(([key, draft]) => [key, cleanDraft(draft)]),
  )
  return { ...saved, drafts }
}
