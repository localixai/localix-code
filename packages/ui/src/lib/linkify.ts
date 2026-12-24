/**
 * Paths written in the agent's Markdown, found before the host is asked whether they are files:
 * inline code that reads as a path (`src/a.ts`, `a.ts:12`, `./x.tsx`, `a.ts#L3-L9`, `~/x`, an
 * absolute path), a Markdown link whose target is a path rather than a web address, and a bare
 * path in prose (a slash and an extension, nothing more daring), and a note's link (`[[Note]]`,
 * `[[Note#Heading|words]]`), which only a host with notes finds. A line suffix (`:12`, `:12:4`,
 * `:3-9`, `#L3-L9`) is split off and read as a range. Pure: the host has the last word (`links`).
 */
import type { Lines } from '@localix-code/contracts'

export interface LinePath {
  readonly path: string
  readonly lines: Lines | null
}

/** `#L3`, `#L3-L9`, `#L3C2-L9C4`. */
const HASH_LINES = /#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?$/
/** `:12`, `:12:4`, `:3-9`, `:12:4-15:2` (columns read and dropped). */
const COLON_LINES = /:(\d+)(?::\d+)?(?:-(\d+)(?::\d+)?)?$/

function range(start: number, end: number | null): Lines | null {
  if (start < 1) return null
  const last = end === null || end < start ? start : end
  return { start, end: last }
}

/** A written path with its line suffix read off: `a.ts:3-9` → `a.ts`, lines 3 to 9. */
export function splitLines(text: string): LinePath {
  const found = HASH_LINES.exec(text) ?? COLON_LINES.exec(text)
  if (!found) return { path: text, lines: null }
  const start = Number(found[1])
  const end = found[2] === undefined ? null : Number(found[2])
  return { path: text.slice(0, found.index), lines: range(start, end) }
}

/** How a range reads after a name: `:12`, or `:3-9`. */
export function lineSuffix(lines: Lines | null): string {
  if (!lines) return ''
  return lines.start === lines.end ? `:${lines.start}` : `:${lines.start}-${lines.end}`
}

const SCHEME = /^[a-z][a-z\d+.-]*:/i
/** A web address or another scheme a path never starts with. */
const URLISH = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:mailto|javascript|data|tel|vscode):)/i
const ROOTED = /^(?:~[\\/]|\.{1,2}[\\/]|[\\/]|[a-z]:[\\/])/i
/** Only what a path is made of: no spaces, brackets, quotes, operators or commas. */
const PATH_CHARS = /^[\w.@+~\\/-]+$/
/** A last name with an extension that has a letter in it: `a.ts`, not `1.2.3` or `e.g.`. */
const NAMED = /(?:^|[\\/])[\w@+-][\w.@+-]*\.[a-z][\w]{0,11}$/i
/** A package name (`@scope/pkg`) or a chain of names with no folder (`a.b.c.d`) is no path. */
const PACKAGE = /^@[\w-]+\/[\w.-]+$/

/** A note's file, whose name is words: the one kind of path with spaces worth asking about. */
const SPACED_NOTE = /^[\p{L}\p{N}_.~/][^`|;&<>$*"\\]*\.md$/iu

/** Whether inline code reads as a path worth asking the host about. */
export function isPathLike(text: string): boolean {
  const written = text.trim()
  if (written.length < 3 || written.length > 400 || URLISH.test(written)) return false
  const { path } = splitLines(written)
  if (SPACED_NOTE.test(path)) return true
  if (!PATH_CHARS.test(path.replace(/^[a-z]:/i, '')) || PACKAGE.test(path) || path.endsWith('.'))
    return false
  if (ROOTED.test(path)) return /[\w]/.test(path.replace(ROOTED, ''))
  const slashed = /[\\/]/.test(path)
  if (NAMED.test(path)) return slashed || path.split('.').length <= 3
  return slashed && path.split(/[\\/]/).every((name) => /^[\w@+-][\w.@+-]*$/.test(name))
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** The path a Markdown link points at, or null for a web address, a mail or an in-page anchor. */
export function linkTarget(href: string): string | null {
  const written = href.trim()
  if (written.length === 0 || written.startsWith('#') || written.startsWith('//')) return null
  if (/^file:/i.test(written)) {
    const path = decode(written.replace(/^file:(?:\/\/)?/i, ''))
    return path.length > 0 ? path.replace(/^\/([a-z]:)/i, '$1') : null
  }
  if (SCHEME.test(written) && !/^[a-z]:[\\/]/i.test(written)) return null
  const path = decode(written)
  return splitLines(path).path.length > 0 ? path : null
}

export interface Span {
  readonly start: number
  readonly end: number
  /** What the host is asked about. */
  readonly text: string
  /** The link's own words, where it has some. */
  readonly label?: string
}

/** A note's link in prose: its target (a name or a path, a heading after `#`), then its words. */
const NOTE = /\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/g

/** How a note's link reads with no words of its own: `Note`, or `Note > Heading`. */
const noteWords = (target: string): string => target.split('#').filter(Boolean).join(' > ')

/** The notes' links in a run of prose, in order, each asked about in its brackets. */
function noteSpans(text: string): Span[] {
  if (!text.includes('[[')) return []
  return Array.from(text.matchAll(NOTE), (found) => {
    const target = (found[1] ?? '').trim()
    return {
      start: found.index,
      end: found.index + found[0].length,
      text: `[[${target}]]`,
      label: found[2]?.trim() || noteWords(target),
    }
  })
}

/**
 * A bare path in prose: a folder, a slash and a name with an extension, optionally a line
 * suffix. Not after a letter, a slash, a colon or a dot (so never inside a web address), not
 * before a letter or a slash.
 */
const BARE =
  /(?<![\w@/\\.:~-])((?:~|\.{1,2})?\/?(?:[\w@+-][\w.@+-]*\/)+[\w@+-][\w.@+-]*\.[a-z]\w{0,11}(?::\d+(?::\d+)?(?:-\d+)?|#L\d+(?:-L?\d+)?)?)(?![\w/])/gi

/** A first name that reads as a host (`www.example.com/…`): a web address without its scheme. */
const DOMAIN = /^[\w-]+(?:\.[\w-]+)+\//

/** The bare paths in a run of prose, in order. */
export function bareSpans(text: string): Span[] {
  if (!text.includes('/')) return []
  const spans: Span[] = []
  for (const found of text.matchAll(BARE)) {
    const written = found[1] ?? ''
    const start = found.index
    const before = text.slice(Math.max(0, start - 12), start)
    if (/[a-z][a-z\d+.-]*:\/*$/i.test(before) || DOMAIN.test(written)) continue
    spans.push({ start, end: start + written.length, text: written })
  }
  return spans
}

/** Every link of a run of prose, in order: the notes', and the paths outside them. */
export function proseSpans(text: string): Span[] {
  const notes = noteSpans(text)
  const paths = bareSpans(text).filter(
    (path) => !notes.some((note) => path.start < note.end && note.start < path.end),
  )
  return [...notes, ...paths].toSorted((a, b) => a.start - b.start)
}
