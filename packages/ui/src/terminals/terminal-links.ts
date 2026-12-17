/**
 * Detects clickable web URLs, `file://` URIs, and file paths (relative, `~/...`, and absolute
 * paths including files outside the repository) across wrapped terminal rows, maps pointer
 * positions to screen cells, and converts matched ranges into highlight marks and viewport boxes.
 */
import type { Lines, TerminalMark, TerminalRow, TerminalScreen } from '@localix-code/contracts'

import { charsOf } from '../controls/terminal-keys.ts'
import { splitLines } from '../lib/linkify.ts'
import type { LinkBox } from '../page/link-leave.tsx'

export type TerminalLinkTarget =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'file'; readonly path: string; readonly lines: Lines | null }

export interface LineLink {
  readonly start: number
  readonly end: number
  readonly target: TerminalLinkTarget
}

export interface TerminalLink {
  readonly target: TerminalLinkTarget
  readonly marks: readonly TerminalMark[]
}

const URL_RE = /(?:https?:\/\/|file:\/\/)[^\s<>'"`[\]{}]+/gi
const PATH_RE =
  /(?<![\w@.~-])((?:~|\.{1,2})?\/[^\s<>'"`()[\]{},;]+|(?:[\w@+-][\w.@+-]*\/)+[\w@+-][\w.@+-]*(?::\d+(?::\d+)?(?:-\d+)?|#L\d+(?:-L?\d+)?|\(\d+(?:,\d+)?\))?|[\w.-]+\.[a-zA-Z]\w{0,11}(?::\d+(?::\d+)?(?:-\d+)?|\(\d+(?:,\d+)?\)))(?![\w/])/g
const PAREN_LINE = /\((\d+)(?:,\d+)?\)$/
const EXT_RE = /\.[a-zA-Z]\w{0,11}$/
const WEB_DOMAIN = /^[\w-]+\.(?:com|org|net|io|dev|ai|app|co|edu|gov)\//i
const PACKAGE_NAME = /^@[\w-]+\/[\w.-]+$/
const HOME_DIR = /^(\/(?:Users|home)\/[^/]+)/

/** Trims trailing sentence punctuation and unmatched closing parens from a matched URL. */
function trimUrl(raw: string): string {
  let end = raw.length
  while (end > 0) {
    const ch = raw[end - 1]
    if (ch === '.' || ch === ',' || ch === ';' || ch === ':' || ch === '!' || ch === '?') {
      end -= 1
      continue
    }
    if (ch === ')') {
      const slice = raw.slice(0, end)
      const opens = (slice.match(/\(/g) ?? []).length
      const closes = (slice.match(/\)/g) ?? []).length
      if (closes > opens) {
        end -= 1
        continue
      }
    }
    break
  }
  return raw.slice(0, end)
}

/** Normalizes `.` and `..` segments in an absolute path. */
function normalizeAbs(path: string): string | null {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.pop() === undefined) return null
  }
  return `/${parts.join('/')}`
}

/** Infers the user's home directory from a known working directory (`/Users/<name>` or `/home/<name>`). */
function homeOf(cwd: string | null): string | null {
  if (cwd === null) return null
  return HOME_DIR.exec(cwd)?.[1] ?? null
}

/** Resolves a parsed file path against `cwd`, supporting `/...`, `~/...`, and relative paths. */
function resolveFilePath(rawPath: string, cwd: string | null): string | null {
  if (rawPath.startsWith('~/')) {
    const home = homeOf(cwd)
    return home === null ? null : normalizeAbs(`${home}/${rawPath.slice(2)}`)
  }
  if (rawPath.startsWith('/')) return normalizeAbs(rawPath)
  if (cwd !== null && cwd.startsWith('/')) return normalizeAbs(`${cwd}/${rawPath}`)
  return rawPath.replace(/^\.\//, '')
}

/** Splits line suffixes including `:12`, `:12:4`, `#L3-L9`, and `foo.ts(12,4)`. */
function parsePathWithLines(token: string): {
  readonly path: string
  readonly lines: Lines | null
} {
  const paren = PAREN_LINE.exec(token)
  if (paren !== null) {
    const line = Number(paren[1])
    return {
      path: token.slice(0, paren.index),
      lines: line >= 1 ? { start: line, end: line } : null,
    }
  }
  return splitLines(token)
}

/** Decodes a `file://...` URI into a file link target. */
function fileUriTarget(uri: string): TerminalLinkTarget | null {
  let raw = uri.replace(/^file:\/\//i, '')
  try {
    raw = decodeURIComponent(raw)
  } catch {
    // Keep raw path when percent-encoding is malformed.
  }
  const normalized = raw.replace(/^\/([a-z]:)/i, '$1')
  const { path, lines } = parsePathWithLines(normalized)
  return path.length > 0 ? { kind: 'file', path, lines } : null
}

/** Whether a candidate token without `file://` looks like a real file path. */
function looksLikeFilePath(path: string, hasLines: boolean): boolean {
  if (path.length < 2 || path.startsWith('//') || PACKAGE_NAME.test(path)) return false
  if (path === '/' || path === './' || path === '../' || path === '~/') return false
  if (path.startsWith('/') || path.startsWith('~/')) {
    return /^[\w.@+~/-]+$/.test(path) && path.includes('/', 1)
  }
  if (path.startsWith('./') || path.startsWith('../')) return /[\w]/.test(path.slice(2))
  if (WEB_DOMAIN.test(path)) return false
  return hasLines || EXT_RE.test(path)
}

/** Parses one file-path candidate token into a `TerminalLinkTarget` if valid. */
function fileTokenTarget(
  raw: string,
  cwd: string | null,
): { target: TerminalLinkTarget; length: number } | null {
  const trimmed = raw.replace(/[.,;!?]+$/, '').replace(/:+$/, '')
  if (trimmed.length === 0) return null
  const { path, lines } = parsePathWithLines(trimmed)
  if (!looksLikeFilePath(path, lines !== null)) return null
  const resolved = resolveFilePath(path, cwd)
  if (resolved === null) return null
  return { target: { kind: 'file', path: resolved, lines }, length: trimmed.length }
}

/** Scans one logical line for clickable web URLs, `file://` URIs, and file paths. */
export function scanLineLinks(line: string, cwd: string | null): LineLink[] {
  const links: LineLink[] = []
  for (const found of line.matchAll(URL_RE)) {
    const start = found.index
    const cleaned = trimUrl(found[0])
    if (cleaned.length === 0) continue
    const target: TerminalLinkTarget | null = /^file:/i.test(cleaned)
      ? fileUriTarget(cleaned)
      : { kind: 'url', url: cleaned }
    if (target !== null) links.push({ start, end: start + cleaned.length, target })
  }
  const covered = (start: number, end: number) =>
    links.some((link) => start < link.end && end > link.start)
  for (const found of line.matchAll(PATH_RE)) {
    const start = found.index
    const parsed = fileTokenTarget(found[1] ?? '', cwd)
    if (parsed === null) continue
    const end = start + parsed.length
    if (!covered(start, end)) links.push({ start, end, target: parsed.target })
  }
  links.sort((a, b) => a.start - b.start)
  return links
}

interface CellPos {
  readonly y: number
  readonly x: number
  readonly wide: boolean
}

/** Appends `text` and records `pos` for each UTF-16 code unit so string indices match `cells`. */
function pushCell(chars: string[], cells: CellPos[], text: string, pos: CellPos): void {
  chars.push(text)
  for (let i = 0; i < text.length; i += 1) cells.push(pos)
}

/** Renders one row into character text + per-code-unit cell coordinates; pads wrapped rows to `cols`. */
function rowCells(
  row: TerminalRow,
  y: number,
  cols: number,
  wrapped: boolean,
): { text: string; cells: CellPos[] } {
  const chars: string[] = []
  const cells: CellPos[] = []
  let col = 0
  for (const span of row) {
    while (col < span.x) {
      pushCell(chars, cells, ' ', { y, x: col, wide: false })
      col += 1
    }
    if (span.wide) {
      pushCell(chars, cells, span.text, { y, x: col, wide: true })
      col += 2
      continue
    }
    for (const ch of charsOf(span.text)) {
      pushCell(chars, cells, ch, { y, x: col, wide: false })
      col += 1
    }
  }
  if (wrapped) {
    while (col < cols) {
      pushCell(chars, cells, ' ', { y, x: col, wide: false })
      col += 1
    }
  }
  return { text: chars.join(''), cells }
}

/** Groups consecutive cell coordinates into per-row `TerminalMark` ranges. */
function marksOf(cells: readonly CellPos[], start: number, end: number): TerminalMark[] {
  const marks: TerminalMark[] = []
  for (let i = start; i < end && i < cells.length; i += 1) {
    const cell = cells[i]
    if (cell === undefined) continue
    const to = cell.wide ? cell.x + 1 : cell.x
    const prev = marks[marks.length - 1]
    if (prev !== undefined && prev.y === cell.y && cell.x <= prev.to + 1) {
      marks[marks.length - 1] = { y: prev.y, from: prev.from, to: Math.max(prev.to, to) }
    } else {
      marks.push({ y: cell.y, from: cell.x, to })
    }
  }
  return marks
}

/** Finds the clickable URL or file path under `cell` across wrapped terminal rows, if any. */
export function findTerminalLink(
  screen: TerminalScreen,
  cell: { readonly x: number; readonly y: number },
  cwd: string | null,
): TerminalLink | null {
  if (cell.y < 0 || cell.y >= screen.lines.length || cell.x < 0 || cell.x >= screen.cols) {
    return null
  }
  let top = cell.y
  while (top > 0 && screen.wrapped[top - 1] === true) top -= 1
  let bottom = cell.y
  while (bottom + 1 < screen.lines.length && screen.wrapped[bottom] === true) bottom += 1

  let text = ''
  const cells: CellPos[] = []
  for (let y = top; y <= bottom; y += 1) {
    const row = screen.lines[y]
    if (row === undefined) continue
    const part = rowCells(row, y, screen.cols, y < bottom)
    text += part.text
    for (const pos of part.cells) cells.push(pos)
  }

  for (const link of scanLineLinks(text, cwd)) {
    const marks = marksOf(cells, link.start, link.end)
    if (marks.some((mark) => mark.y === cell.y && cell.x >= mark.from && cell.x <= mark.to)) {
      return { target: link.target, marks }
    }
  }
  return null
}

/** Measures `1ch` width and `1.3em` row height from the terminal's hidden `10ch × 1.3em` probe. */
function cellSize(
  measure: HTMLElement | null,
): { readonly ch: number; readonly row: number } | null {
  if (measure === null) return null
  const rect = measure.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { ch: rect.width / 10, row: rect.height }
}

/** Maps viewport pointer coordinates to a `{ x, y }` terminal cell, or null when outside. */
export function cellAtPointer(
  pre: HTMLElement | null,
  measure: HTMLElement | null,
  screen: TerminalScreen,
  point: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } | null {
  const size = cellSize(measure)
  if (pre === null || size === null) return null
  const rect = pre.getBoundingClientRect()
  const x = Math.floor((point.x - rect.left) / size.ch)
  const y = Math.floor((point.y - rect.top) / size.row)
  if (x < 0 || y < 0 || x >= screen.cols || y >= screen.lines.length) return null
  return { x, y }
}

/** Computes the viewport `LinkBox` of `mark` for anchoring the link chooser menu. */
export function markBox(
  pre: HTMLElement | null,
  measure: HTMLElement | null,
  mark: TerminalMark,
): LinkBox | null {
  const size = cellSize(measure)
  if (pre === null || size === null) return null
  const rect = pre.getBoundingClientRect()
  return {
    left: rect.left + mark.from * size.ch,
    top: rect.top + mark.y * size.row,
    width: (mark.to - mark.from + 1) * size.ch,
    height: size.row,
  }
}

/** Short tooltip text describing where a hovered terminal link will open. */
export function linkTitle(target: TerminalLinkTarget): string {
  if ('url' in target) return target.url
  const lines = target.lines
  if (lines === null) return target.path
  return lines.start === lines.end
    ? `${target.path}:${lines.start}`
    : `${target.path}:${lines.start}-${lines.end}`
}
