/**
 * What a drag brings, read from its data the way the editor hands it to a webview (only while
 * Shift is held): the editor's own URI list, a plain `text/uri-list`, `resourceurls` (a JSON array
 * of URIs), `codeeditors` (JSON, each with its `resource`), and `Files` from the system. Every
 * local URI becomes a ref, a folder when its URI ends in `/` (else a file; the host reads what it
 * is), each path once whichever types carried it. System files bring no path into a webview:
 * the caller reads images as image parts and hands the rest's bytes to the host, which keeps them
 * as files. A drag of the ui's own files and folders (`drag/payload.ts`) is read first: each
 * becomes its ref, as picking it with @ does. Pure: the data is read through `DropSource`.
 */
import type { DraftPart } from '@localix-code/contracts'

import { absolute, DRAG_TYPES, dragKind, readDrag } from '../drag/payload.ts'

/** The part of a `DataTransfer` the reader uses. */
export interface DropSource {
  readonly types: readonly string[]
  readonly getData: (type: string) => string
  readonly files: readonly { readonly type: string; readonly name: string }[]
}

export interface DropRead {
  readonly parts: readonly DraftPart[]
  /** The indexes into `files` of the images, which the caller reads as image parts. */
  readonly images: readonly number[]
  /** The indexes into `files` of the rest: a webview gets no path for them, only their bytes. */
  readonly others: readonly number[]
}

const URI_LISTS = ['application/vnd.code.uri-list', 'text/uri-list'] as const
const RESOURCE_URLS = 'resourceurls'
const CODE_EDITORS = 'codeeditors'
const FILES = 'Files'

const KNOWN = [...URI_LISTS, RESOURCE_URLS, CODE_EDITORS, FILES, DRAG_TYPES.entries].map((type) =>
  type.toLowerCase(),
)

/** Whether a drag carries anything the composer can take (its data is readable only on drop):
 * not the ui's own tabs or sessions, which have other places to go. */
export function usableDrag(types: readonly string[]): boolean {
  const ours = dragKind(types)
  if (ours !== null) return ours === 'entries'
  return types.some((type) => KNOWN.includes(type.toLowerCase()))
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    // Data from another program can be anything; what does not parse carries nothing for us.
    return null
  }
}

/** A URI as a string, from a string or a serialised URI object (`{ scheme, path }`). */
function uriText(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (typeof record['external'] === 'string') return record['external']
  if (typeof record['scheme'] === 'string' && typeof record['path'] === 'string') {
    return `${record['scheme']}://${record['path']}`
  }
  return null
}

const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))

const READERS: Readonly<Record<string, (text: string) => readonly string[]>> = {
  [URI_LISTS[0]]: lines,
  [URI_LISTS[1]]: lines,
  [RESOURCE_URLS]: (text) => {
    const list = parseJson(text)
    return Array.isArray(list) ? list.flatMap((item) => uriText(item) ?? []) : []
  },
  [CODE_EDITORS]: (text) => {
    const list = parseJson(text)
    const items = Array.isArray(list) ? list : [list]
    return items.flatMap((item) =>
      typeof item === 'object' && item !== null
        ? (uriText((item as { resource?: unknown }).resource) ?? [])
        : [],
    )
  },
}

/** A local `file:` URI as a path and whether it names a folder; null for anything else. */
function localPath(uri: string): { readonly path: string; readonly folder: boolean } | null {
  if (!uri.startsWith('file:')) return null
  try {
    const raw = decodeURIComponent(new URL(uri).pathname)
    const folder = raw.length > 1 && raw.endsWith('/')
    return { path: folder ? raw.slice(0, -1) : raw, folder }
  } catch {
    // A malformed URI names no file.
    return null
  }
}

function refsOf(uris: readonly string[]): DraftPart[] {
  const seen = new Set<string>()
  const parts: DraftPart[] = []
  for (const uri of uris) {
    const local = localPath(uri)
    if (!local || seen.has(local.path)) continue
    seen.add(local.path)
    parts.push({
      kind: 'ref',
      ref: local.folder
        ? { kind: 'folder', path: local.path }
        : { kind: 'file', path: local.path, lines: null },
    })
  }
  return parts
}

export function readDrop(source: DropSource): DropRead {
  const ours = readDrag(source)
  if (ours !== null) {
    const entries = 'entries' in ours ? ours.entries : []
    const parts = entries.map((entry): DraftPart => ({
      kind: 'ref',
      ref: entry.folder
        ? { kind: 'folder', path: absolute(entry) }
        : { kind: 'file', path: absolute(entry), lines: null },
    }))
    return { parts, images: [], others: [] }
  }
  const uris = source.types.flatMap((type) => {
    const read = READERS[type.toLowerCase()]
    return read ? read(source.getData(type)) : []
  })
  const parts = refsOf(uris)
  const images = source.files.flatMap((file, index) =>
    file.type.startsWith('image/') ? [index] : [],
  )
  // A drag from the explorer also lists its files under `Files`; only take them when no URI did.
  const others =
    parts.length > 0
      ? []
      : source.files.flatMap((file, index) => (file.type.startsWith('image/') ? [] : [index]))
  return { parts, images: parts.length > 0 ? [] : images, others }
}
