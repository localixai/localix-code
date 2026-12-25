/**
 * A work session's documents: what it has open beside its chat (files, diffs, terminals) and which
 * one is in front. Each session keeps its own, so going back to a session brings back its files
 * and its terminals; closing the one in front brings the last left forward, and the closed ones
 * are kept to open again, the last closed first (⇧⌘T).
 *
 * Pure: the store that keeps them (`docs-store.ts`) and the pages that draw them take these.
 */

import { webAddress } from '../web/page-address.ts'
import type { Split } from './split-keys.ts'
import { leavesOf } from './pane-tree.ts'
import {
  focusedIn,
  heirOf,
  splitOf,
  splitsOf,
  splitsRenamed,
  splitsWithout,
  withSplits,
} from './split-keys.ts'

export type Doc =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'diff'; readonly path: string }
  | { readonly kind: 'terminal'; readonly id: string }
  /** A turn's changes the chat showed (`compares.ts`): kept for this visit, not across a reload. */
  | { readonly kind: 'compare'; readonly id: string; readonly title: string }
  /** An image opened from a chat chip (`images.ts`): kept for this visit, not across a reload. */
  | { readonly kind: 'image'; readonly id: string; readonly title: string }
  /** The project's board: localixd's tasks of the workspace's folder (`board/`), open once. */
  | { readonly kind: 'board' }
  /** A web page in the in-app browser (`web/web-pages.ts`): its id, and the address it was last at,
   *  kept so the page comes back there. */
  | { readonly kind: 'page'; readonly id: string; readonly url: string }
  /** One of the computer's devices with a screen (`device/`), by its name; null while one is chosen. */
  | { readonly kind: 'device'; readonly id: string | null }

export interface WorkDocs {
  readonly docs: readonly Doc[]
  /** The document in front, by its key; null when none is. */
  readonly front: string | null
  /** The documents closed, the last closed last, for Reopen Closed Tab (⇧⌘T). */
  readonly closed?: readonly Doc[]
  /** The tabs of several panes (`split-keys.ts`); a document in none is a tab of its own. */
  readonly splits?: readonly Split[]
}

/** How many closed documents a session keeps. */
const CLOSED_KEPT = 50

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
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
    device: () => null,
  })

/** The file an editor document shows; null for a diff or a terminal. */
export const fileOf = (doc: Doc): string | null =>
  byKind(doc, {
    file: (file) => file.path,
    diff: () => null,
    terminal: () => null,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
    device: () => null,
  })

/** The terminal a document shows; null for a file, a diff or a page. */
export const terminalOf = (doc: Doc): string | null =>
  byKind(doc, {
    file: () => null,
    diff: () => null,
    terminal: (d) => d.id,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
    device: () => null,
  })

/** The page a document shows; null for any other document. */
export const pageOf = (doc: Doc): { readonly id: string; readonly url: string } | null =>
  byKind<{ readonly id: string; readonly url: string } | null>(doc, {
    file: () => null,
    diff: () => null,
    terminal: () => null,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: (d) => d,
    device: () => null,
  })

/** The device a document shows; null for any other document, and while one is chosen. */
export const deviceOf = (doc: Doc): string | null =>
  byKind(doc, {
    file: () => null,
    diff: () => null,
    terminal: () => null,
    compare: () => null,
    image: () => null,
    board: () => null,
    page: () => null,
    device: (d) => d.id,
  })

/** Normalizes slashes, collapses redundant segments, and strips a matching project `root` prefix
 *  so absolute and project-relative paths for the same file share one tab key. */
export function normalizeDocPath(path: string, root?: string): string {
  let clean = path
    .replaceAll('\\', '/')
    .replace(/\/+/g, '/')
    .replace(/(\/\.)+\//g, '/')
  while (clean.startsWith('./')) clean = clean.slice(2)
  if (root !== undefined && root !== '') {
    const cleanRoot = root
      .replaceAll('\\', '/')
      .replace(/\/+/g, '/')
      .replace(/(\/\.)+\//g, '/')
      .replace(/\/+$/, '')
    if (cleanRoot !== '' && clean.startsWith(`${cleanRoot}/`)) {
      clean = clean.slice(cleanRoot.length + 1)
      while (clean.startsWith('./')) clean = clean.slice(2)
    }
  }
  return clean
}

const normalizedDoc = (doc: Doc): Doc =>
  byKind<Doc>(doc, {
    file: (d) => {
      const path = normalizeDocPath(d.path)
      return path === d.path ? d : { kind: 'file', path }
    },
    diff: (d) => {
      const path = normalizeDocPath(d.path)
      return path === d.path ? d : { kind: 'diff', path }
    },
    terminal: (d) => d,
    compare: (d) => d,
    image: (d) => d,
    board: (d) => d,
    page: (d) => d,
    device: (d) => d,
  })

/** A document's key, one per document: a file and its diff are two, a page is open once. */
export const docKey = (doc: Doc): string =>
  byKind(doc, {
    file: (d) => `f:${normalizeDocPath(d.path)}`,
    diff: (d) => `d:${normalizeDocPath(d.path)}`,
    terminal: (d) => `t:${d.id}`,
    compare: (d) => `c:${d.id}`,
    image: (d) => `i:${d.id}`,
    board: () => 'b:board',
    page: (d) => `p:${d.id}`,
    device: (d) => `v:${d.id ?? ''}`,
  })

/** The document in front, or null. */
export const frontOf = (now: WorkDocs): Doc | null =>
  now.docs.find((doc) => docKey(doc) === now.front) ?? null

/** `doc` brought to the front, added at the end when it is not open yet. */
export function opened(now: WorkDocs, doc: Doc): WorkDocs {
  const next = normalizedDoc(doc)
  const key = docKey(next)
  const there = now.docs.some((each) => docKey(each) === key)
  const docs = there ? now.docs : [...now.docs, next]
  return { ...now, docs, front: key, ...withSplits(focusedIn(now.splits, key)) }
}

/** The tab that shows the page at `url`, or null: an address opened again goes to it. */
export function pageAt(now: WorkDocs, url: string): Doc | null {
  const same = (one: string | undefined) => one !== undefined && URL.parse(one)?.href === asked
  const asked = URL.parse(url)?.href
  return now.docs.find((doc) => same(pageOf(doc)?.url)) ?? null
}

/** Whether a closed document can open again: a terminal's shell ends with its tab, and a
 *  choice of devices never made is nothing to come back to. */
const reopens = (doc: Doc): boolean =>
  terminalOf(doc) === null && docKey(doc) !== docKey({ kind: 'device', id: null })

/** The key in front for `key`: the pane in focus of its split when it is in one, else itself. */
const focusOf = (splits: readonly Split[] | undefined, key: string): string =>
  splitOf(splits, key)?.focus ?? key

/**
 * The document `key` closed, kept to reopen. In front, the pane before it in its split takes the
 * keys, else the last tab left comes forward; a split left with one pane is a tab again.
 */
export function closed(now: WorkDocs, key: string): WorkDocs {
  const gone = now.docs.find((each) => docKey(each) === key)
  const docs = now.docs.filter((each) => docKey(each) !== key)
  const kept = now.closed ?? []
  const closedNow =
    gone === undefined || !reopens(gone)
      ? kept
      : [...kept.filter((each) => docKey(each) !== key), gone].slice(-CLOSED_KEPT)
  const split = splitOf(now.splits, key)
  const splits = splitsWithout(now.splits, key)
  const rest = { ...(closedNow.length === 0 ? {} : { closed: closedNow }), ...withSplits(splits) }
  if (now.front !== key) return { docs, front: now.front, ...rest }
  const heir = split === null ? null : heirOf(split, key)
  const last = docs.at(-1)
  const next = heir ?? (last === undefined ? null : docKey(last))
  return { docs, front: next === null ? null : focusOf(splits, next), ...rest }
}

/** The document closed last opened again in front; as it was when nothing was closed. */
export function reopened(now: WorkDocs): WorkDocs {
  const last = now.closed?.at(-1)
  if (last === undefined) return now
  const back = opened(now, last)
  return { ...back, closed: (now.closed ?? []).slice(0, -1) }
}

/** The documents' keys in their row's order that stand with `key`: its split's, else itself. */
const withIt = (now: WorkDocs, key: string): readonly string[] => {
  const split = splitOf(now.splits, key)
  if (split === null) return [key]
  const keys = new Set(leavesOf(split.tree))
  return now.docs.map(docKey).filter((one) => keys.has(one))
}

/** The document `key` moved to stand before `before` (at the end when null), as a tab dragged
 * along the row, a split's panes moving together; the front stays as it was. */
export function moved(now: WorkDocs, key: string, before: string | null): WorkDocs {
  const moving = new Set(withIt(now, key))
  if (!now.docs.some((each) => docKey(each) === key) || moving.has(before ?? '')) return now
  const block = now.docs.filter((each) => moving.has(docKey(each)))
  const rest = now.docs.filter((each) => !moving.has(docKey(each)))
  const target = before === null ? null : (withIt(now, before)[0] ?? before)
  const at = target === null ? -1 : rest.findIndex((each) => docKey(each) === target)
  const docs = at < 0 ? [...rest, ...block] : [...rest.slice(0, at), ...block, ...rest.slice(at)]
  return { ...now, docs }
}

/** The document `key` brought to the front, if it is open. */
export const fronted = (now: WorkDocs, key: string): WorkDocs =>
  now.docs.some((doc) => docKey(doc) === key)
    ? { ...now, front: key, ...withSplits(focusedIn(now.splits, key)) }
    : now

/** Documents of a terminal that is gone dropped, as a terminal closes with its shell. */
export function withTerminals(now: WorkDocs, live: ReadonlySet<string>): WorkDocs {
  const gone = now.docs.filter((doc) => {
    const id = terminalOf(doc)
    return id !== null && !live.has(id)
  })
  return gone.reduce((docs, doc) => closed(docs, docKey(doc)), now)
}

/** Page `id` now at `url`, so it comes back there; the same documents when it already was. */
export function pageMoved(now: WorkDocs, id: string, url: string): WorkDocs {
  const at = now.docs.findIndex((doc) => pageOf(doc)?.id === id)
  const page = at < 0 ? null : pageOf(now.docs[at] as Doc)
  if (page === null || page.url === url || !webAddress(url)) return now
  const docs = now.docs.with(at, { kind: 'page', id, url })
  return { ...now, docs }
}

/** The tab that offers the devices is device `id`'s from now on, in its place and its split; where
 *  that device has a tab already, that one comes to the front and the offer goes. */
export function deviceChosen(now: WorkDocs, id: string): WorkDocs {
  const [offer, chosen] = [docKey({ kind: 'device', id: null }), docKey({ kind: 'device', id })]
  if (now.docs.some((doc) => docKey(doc) === chosen)) return fronted(closed(now, offer), chosen)
  const rename = (key: string) => (key === offer ? chosen : key)
  return {
    ...now,
    docs: now.docs.map((doc) => (docKey(doc) === offer ? { kind: 'device', id } : doc)),
    front: now.front === null ? null : rename(now.front),
    ...withSplits(splitsRenamed(now.splits ?? [], rename)),
  }
}

/** The path `path` names after the entry `from` was renamed to `to`: itself or one under it. */
const movedPath = (path: string, from: string, to: string): string =>
  path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path

/** The entry `from` renamed to `to`: the documents of it, and of the files under a folder, follow
 * it, the one in front staying in front. */
export function renamed(now: WorkDocs, from: string, to: string): WorkDocs {
  const move = (doc: Doc): Doc =>
    byKind<Doc>(doc, {
      file: (d) => ({ kind: 'file', path: movedPath(d.path, from, to) }),
      diff: (d) => ({ kind: 'diff', path: movedPath(d.path, from, to) }),
      terminal: (d) => d,
      compare: (d) => d,
      image: (d) => d,
      board: (d) => d,
      page: (d) => d,
      device: (d) => d,
    })
  const docs = now.docs.map(move)
  const at = now.docs.findIndex((doc) => docKey(doc) === now.front)
  const front = at < 0 ? now.front : docKey(docs[at] as Doc)
  const keyMoved = (key: string): string => {
    const was = now.docs.findIndex((doc) => docKey(doc) === key)
    return was < 0 ? key : docKey(docs[was] as Doc)
  }
  return {
    docs,
    front,
    ...(now.closed === undefined ? {} : { closed: now.closed.map(move) }),
    ...withSplits(splitsRenamed(now.splits ?? [], keyMoved)),
  }
}

const text = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** A document read back from what was kept or carried; null for anything that does not read. */
export function readDoc(value: unknown): Doc | null {
  if (typeof value !== 'object' || value === null) return null
  const { kind, path, id } = value as Record<string, unknown>
  if ((kind === 'file' || kind === 'diff') && text(path)) return { kind, path }
  if (kind === 'terminal' && text(id)) return { kind, id }
  if (kind === 'board') return { kind }
  if (kind === 'device') return { kind, id: text(id) ? id : null }
  const { url } = value as Record<string, unknown>
  if (kind === 'page' && text(id) && text(url) && webAddress(url)) return { kind, id, url }
  return null
}

const docsOf = (value: unknown): Doc[] =>
  Array.isArray(value) ? value.map(readDoc).filter((doc): doc is Doc => doc !== null) : []

function workDocsOf(value: unknown): WorkDocs | null {
  if (typeof value !== 'object' || value === null) return null
  const { docs, front, closed: gone, splits } = value as Record<string, unknown>
  if (!Array.isArray(docs)) return null
  const kept = docsOf(docs)
  const keys = new Set(kept.map(docKey))
  const back = docsOf(gone).slice(-CLOSED_KEPT)
  const tabs = splitsOf(splits, keys)
  // One in front that is not kept across a reload (a compare, an image) leaves as if closed.
  const last = kept.at(-1)
  const next = last === undefined ? null : focusOf(tabs, docKey(last))
  return {
    docs: kept,
    front: text(front) && keys.has(front) ? front : next,
    ...(back.length === 0 ? {} : { closed: back }),
    ...withSplits(tabs),
  }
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
