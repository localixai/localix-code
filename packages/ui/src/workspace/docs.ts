/**
 * A work session's documents: what it has open beside its chat (files, diffs, terminals) and which
 * one is in front. Each session keeps its own, so going back to a session brings back its files
 * and its terminals; closing the one in front brings the last left forward.
 *
 * Pure: the store that keeps them (`docs-store.ts`) and the pages that draw them take these.
 */

import type { AppPage } from '../slots.tsx'

export type Doc =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'diff'; readonly path: string }
  | { readonly kind: 'terminal'; readonly id: string }
  | { readonly kind: 'page'; readonly page: AppPage }

export interface WorkDocs {
  readonly docs: readonly Doc[]
  /** The document in front, by its key; null when none is. */
  readonly front: string | null
}

export const NO_DOCS: WorkDocs = { docs: [], front: null }

/** One answer per kind of document, each given its own kind (LS-TYPE-3). */
export type ByKind<T> = { readonly [K in Doc['kind']]: (doc: Extract<Doc, { kind: K }>) => T }

/** `table`'s answer for `doc`. */
export const byKind = <T>(doc: Doc, table: ByKind<T>): T =>
  (table[doc.kind] as (doc: Doc) => T)(doc)

/** The file a document shows (its text or its diff); null for a terminal. */
export const pathOf = (doc: Doc): string | null =>
  byKind(doc, {
    file: (d) => d.path,
    diff: (d) => d.path,
    terminal: () => null,
    page: () => null,
  })

/** The terminal a document shows; null for a file or a diff. */
/** The file an editor document shows; null for a diff or a terminal. */
export const fileOf = (doc: Doc): string | null =>
  byKind(doc, {
    file: (file) => file.path,
    diff: () => null,
    terminal: () => null,
    page: () => null,
  })

export const terminalOf = (doc: Doc): string | null =>
  byKind(doc, { file: () => null, diff: () => null, terminal: (d) => d.id, page: () => null })

/** A document's key, one per document: a file and its diff are two, a page is open once. */
export const docKey = (doc: Doc): string =>
  byKind(doc, {
    file: (d) => `f:${d.path}`,
    diff: (d) => `d:${d.path}`,
    terminal: (d) => `t:${d.id}`,
    page: (d) => `p:${d.page}`,
  })

/** The document in front, or null. */
export const frontOf = (now: WorkDocs): Doc | null =>
  now.docs.find((doc) => docKey(doc) === now.front) ?? null

/** `doc` brought to the front, added at the end when it is not open yet. */
export function opened(now: WorkDocs, doc: Doc): WorkDocs {
  const key = docKey(doc)
  const there = now.docs.some((each) => docKey(each) === key)
  return { docs: there ? now.docs : [...now.docs, doc], front: key }
}

/** The document `key` closed; the last one left comes forward if it was in front. */
export function closed(now: WorkDocs, key: string): WorkDocs {
  const docs = now.docs.filter((each) => docKey(each) !== key)
  if (now.front !== key) return { docs, front: now.front }
  const last = docs.at(-1)
  return { docs, front: last === undefined ? null : docKey(last) }
}

/** The document `key` brought to the front, if it is open. */
export const fronted = (now: WorkDocs, key: string): WorkDocs =>
  now.docs.some((doc) => docKey(doc) === key) ? { ...now, front: key } : now

/** Documents of a terminal that is gone dropped, as a terminal closes with its shell. */
export function withTerminals(now: WorkDocs, live: ReadonlySet<string>): WorkDocs {
  const gone = now.docs.filter((doc) => {
    const id = terminalOf(doc)
    return id !== null && !live.has(id)
  })
  return gone.reduce((docs, doc) => closed(docs, docKey(doc)), now)
}

/** The path `path` names after the entry `from` was renamed to `to`: itself or one under it. */
const movedPath = (path: string, from: string, to: string): string =>
  path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path

/** The entry `from` renamed to `to`: the documents of it, and of the files under a folder, follow
 * it, the one in front staying in front. */
export function renamed(now: WorkDocs, from: string, to: string): WorkDocs {
  const docs = now.docs.map((doc) =>
    byKind<Doc>(doc, {
      file: (d) => ({ kind: 'file', path: movedPath(d.path, from, to) }),
      diff: (d) => ({ kind: 'diff', path: movedPath(d.path, from, to) }),
      terminal: (d) => d,
      page: (d) => d,
    }),
  )
  const at = now.docs.findIndex((doc) => docKey(doc) === now.front)
  const front = at < 0 ? now.front : docKey(docs[at] as Doc)
  return { docs, front }
}

const APP_PAGES: readonly AppPage[] = ['usage', 'agents', 'daemon']

const text = (value: unknown): value is string => typeof value === 'string' && value !== ''

function docOf(value: unknown): Doc | null {
  if (typeof value !== 'object' || value === null) return null
  const { kind, path, id } = value as Record<string, unknown>
  if ((kind === 'file' || kind === 'diff') && text(path)) return { kind, path }
  if (kind === 'terminal' && text(id)) return { kind, id }
  const { page } = value as Record<string, unknown>
  if (kind === 'page' && APP_PAGES.some((one) => one === page))
    return { kind, page: page as AppPage }
  return null
}

function workDocsOf(value: unknown): WorkDocs | null {
  if (typeof value !== 'object' || value === null) return null
  const { docs, front } = value as Record<string, unknown>
  if (!Array.isArray(docs)) return null
  const kept = docs.map(docOf).filter((doc): doc is Doc => doc !== null)
  const keys = new Set(kept.map(docKey))
  return { docs: kept, front: text(front) && keys.has(front) ? front : null }
}

/** Every session's documents read back from what was kept; what does not read is left out. */
export function sessionsOf(value: unknown): Readonly<Record<string, WorkDocs>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const out: Record<string, WorkDocs> = {}
  for (const [session, kept] of Object.entries(value)) {
    const docs = workDocsOf(kept)
    if (docs !== null) out[session] = docs
  }
  return out
}
