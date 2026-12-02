//! Paths as the chat writes and reads them, pure: a line suffix split off a written path
//! (`a.rs:12`, `a.rs:12:4`, `a.rs:3-9`, `a.rs#L3-L9`) and written again (`:12`, `:3-9`), the
//! `file://` address of a path and its lines and the way back, a path shown from the session's
//! folder, and the three ways a path is written in the agent's answer that may become a link:
//! inline code that reads as a path, a Markdown link whose target is no web address, and a bare
//! path in prose (folders, a name and an extension). The host has the last word on whether a path
//! is there (`exists`); until it answers, nothing here is drawn as a link.
import { nth } from '../shared/nth'

/** A run of lines of a file, first and last, counted from 1. */
export interface Lines {
  readonly start: number
  readonly end: number
}

/** A written path with the lines and the column its suffix named. */
export interface Written {
  readonly path: string
  readonly lines: Lines | null
  readonly col: number | null
}

/** The path and lines a `file://` address names, and whether it is a folder's. */
export interface Addressed {
  readonly path: string
  readonly lines: Lines | null
  readonly folder: boolean
}

/** A bare path found in prose: where it starts and ends, and what it says. */
export interface Span {
  readonly start: number
  readonly end: number
  readonly text: string
}

const hashLines = /#L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C\d+)?)?$/
const colonLines = /:(\d+)(?::(\d+))?(?:-(\d+)(?::\d+)?)?$/

/** A written path and its lines: `a.rs:3-9` is `a.rs`, lines 3 to 9; `a.rs:12:4` line 12, col 4. */
export function splitLines(text: string): Written {
  const found = hashLines.exec(text) ?? colonLines.exec(text)
  if (!found || Number(nth(found, 1)) < 1) return { path: text, lines: null, col: null }
  const start = Number(nth(found, 1))
  const end = found[3] === undefined ? start : Math.max(start, Number(found[3]))
  return { path: text.slice(0, found.index), lines: { start, end }, col: found[2] ? Number(found[2]) : null }
}

/** How lines read after a name: `:12`, or `:3-9`; nothing without lines. */
export const lineSuffix = (lines: Lines | null | undefined): string => !lines ? '' : lines.start === lines.end ? `:${lines.start}`
  : `:${lines.start}-${lines.end}`

/** The last name of a path, a folder's without its closing slash. */
export const baseName = (path: string): string => path.replace(/\/+$/, '').split('/').at(-1) || path

/** The `file://` address of an absolute path, each name escaped, with `#L3-L9` for its lines. */
export function fileUri(path: string, lines: Lines | null = null): string {
  const at = lines ? lines.start === lines.end ? `#L${lines.start}` : `#L${lines.start}-L${lines.end}` : ''
  return `file://${path.split('/').map(encodeURIComponent).join('/')}${at}`
}

/** The path and lines a `file://` address names (a folder's closing slash kept), or null. */
export function uriPath(uri: unknown): Addressed | null {
  if (typeof uri !== 'string' || !/^file:/i.test(uri)) return null
  const parts = uri.split('#')
  const address = nth(parts, 0)
  const fragment = parts[1] ?? ''
  let path: string
  try { path = decodeURIComponent(address.replace(/^file:(\/\/)?/i, '')) } catch { return null }
  if (!path) return null
  const { lines }: { readonly lines: Lines | null } = fragment ? splitLines(`#${fragment}`) : { lines: null }
  return { path, lines, folder: path.endsWith('/') }
}

/** A path as the person reads it: from the session's folder when it is inside it. */
export function shownPath(path: string, folder: string | null | undefined): string {
  const root = (folder || '').replace(/\/+$/, '')
  return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
}

const urlish = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:mailto|javascript|data|tel):)/i
const rooted = /^(?:~\/|\.{1,2}\/|\/)/
const pathChars = /^[\w.@+~/-]+$/
const named = /(?:^|\/)[\w@+-][\w.@+-]*\.[a-z]\w{0,11}$/i
const scoped = /^@[\w-]+\/[\w.-]+$/

/** Whether inline code reads as a path worth asking the host about (`src/a.rs`, `a.rs:12`,
 *  `./x.tsx`, `~/x`, `/abs/x`), and not as a package (`@scope/pkg`), a version or a sentence. */
export function isPathLike(text: string): boolean {
  const written = text.trim()
  if (written.length < 3 || written.length > 400 || urlish.test(written)) return false
  const { path } = splitLines(written)
  if (!pathChars.test(path) || scoped.test(path) || path.endsWith('.')) return false
  if (rooted.test(path)) return /\w/.test(path.replace(rooted, ''))
  const slashed = path.includes('/')
  if (named.test(path)) return slashed || path.split('.').length <= 3
  return slashed && path.split('/').every((name) => /^[\w@+-][\w.@+-]*$/.test(name))
}

/** The path a Markdown link points at, or null for a web address, a mail or an in-page anchor. */
export function linkTarget(href: string | null | undefined): string | null {
  const written = (href || '').trim()
  if (!written || written.startsWith('#') || written.startsWith('//')) return null
  if (/^file:/i.test(written)) {
    const at = uriPath(written)
    return at ? `${at.path}${at.lines ? lineSuffix(at.lines) : ''}` : null
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(written)) return null
  try { return decodeURIComponent(written) } catch { return written }
}

// A bare path: folders, a name with an extension, maybe a line suffix; never inside a web
// address (not after a letter, slash, colon or dot) and not before a letter or a slash.
const bare = /(?<![\w@/.:~-])((?:~|\.{1,2})?\/?(?:[\w@+-][\w.@+-]*\/)+[\w@+-][\w.@+-]*\.[a-z]\w{0,11}(?::\d+(?::\d+)?(?:-\d+)?|#L\d+(?:-L?\d+)?)?)(?![\w/])/gi
const domain = /^[\w-]+(?:\.[\w-]+)+\//

/** The bare paths in a run of prose, in order: `{start, end, text}`. */
export function bareSpans(text: string): Span[] {
  if (!text.includes('/')) return []
  const spans: Span[] = []
  for (const found of text.matchAll(bare)) {
    const written = nth(found, 1)
    const before = text.slice(Math.max(0, found.index - 12), found.index)
    if (/[a-z][a-z\d+.-]*:\/*$/i.test(before) || domain.test(written)) continue
    spans.push({ start: found.index, end: found.index + written.length, text: written })
  }
  return spans
}
