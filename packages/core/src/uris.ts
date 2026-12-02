/**
 * The URIs prompt content travels under: a file or folder as `file://` (a folder ends in `/`, a
 * line range is the `#L3-L9` fragment), and text the editor gathered (problems, a terminal's
 * output, changes) under a scheme of our own that names its source and the chip's label.
 */
import type { ContextSource, Lines } from '@localix-code/contracts'
import { CONTEXT_SOURCES } from '@localix-code/contracts'

const CONTEXT_SCHEME = 'localix-context:'

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** A path as a `file://` URI, each segment encoded so `#`, `?` and `%` stay in the path. */
export function uriOf(path: string): string {
  const slashed = path.replaceAll('\\', '/')
  const rooted = slashed.startsWith('/') ? slashed : `/${slashed}`
  return `file://${rooted.split('/').map(encodeURIComponent).join('/')}`
}

/** `#L3-L9` for a range, '' for none. */
export function fragmentOf(lines: Lines | null): string {
  return lines ? `#L${lines.start}-L${lines.end}` : ''
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

interface Located {
  readonly path: string
  readonly lines: Lines | null
  /** The URI's path ended in `/`: a folder. */
  readonly folder: boolean
}

/** The path a `file://` URI names (a Windows drive without its leading slash), and its range. */
export function locate(uri: string): Located {
  const hash = uri.indexOf('#')
  const base = hash < 0 ? uri : uri.slice(0, hash)
  const fragment = hash < 0 ? '' : uri.slice(hash + 1)
  const raw = base.replace(/^file:\/\//, '')
  const folder = raw.length > 1 && raw.endsWith('/')
  const trimmed = folder ? raw.slice(0, -1) : raw
  const path = trimmed
    .split('/')
    .map(decode)
    .join('/')
    .replace(/^\/([A-Za-z]:)/, '$1')
  const range = /^L(\d+)(?:-L?(\d+))?$/.exec(fragment)
  const start = range ? Number(range[1]) : null
  const lines = start === null ? null : { start, end: Number(range?.[2] ?? start) }
  return { path, lines, folder }
}

/** `localix-context:problems?label=…`, with `&ref=…` when the part names what it was read from. */
export function contextUri(source: ContextSource, label: string, ref: string | null): string {
  const tail = ref === null ? '' : `&ref=${encodeURIComponent(ref)}`
  return `${CONTEXT_SCHEME}${source}?label=${encodeURIComponent(label)}${tail}`
}

const SOURCES: ReadonlySet<string> = new Set(CONTEXT_SOURCES)

function isSource(text: string): text is ContextSource {
  return SOURCES.has(text)
}

export interface ContextAt {
  readonly source: ContextSource
  readonly label: string
  readonly ref: string | null
}

/** The source, label and ref a context URI carries, or null for another URI. */
export function contextOf(uri: string): ContextAt | null {
  if (!uri.startsWith(CONTEXT_SCHEME)) return null
  const rest = uri.slice(CONTEXT_SCHEME.length)
  const query = rest.indexOf('?')
  const source = query < 0 ? rest : rest.slice(0, query)
  const params = query < 0 ? '' : rest.slice(query + 1)
  const label = /(?:^|&)label=([^&]*)/.exec(params)?.[1] ?? ''
  const ref = /(?:^|&)ref=([^&]*)/.exec(params)?.[1]
  return isSource(source)
    ? { source, label: decode(label), ref: ref === undefined ? null : decode(ref) }
    : null
}

const MIMES: Readonly<Record<string, string>> = {
  ts: 'text/x-typescript',
  tsx: 'text/x-typescript',
  js: 'text/javascript',
  jsx: 'text/javascript',
  json: 'application/json',
  md: 'text/markdown',
  py: 'text/x-python',
  rs: 'text/x-rust',
  go: 'text/x-go',
  html: 'text/html',
  css: 'text/css',
}

/** A snippet's media type by its file's extension; text/plain when not a simple one. */
export function mimeOf(path: string): string {
  const extension = /\.([A-Za-z0-9]+)$/.exec(baseName(path))?.[1]?.toLowerCase() ?? ''
  return Object.hasOwn(MIMES, extension) ? (MIMES[extension] ?? 'text/plain') : 'text/plain'
}
