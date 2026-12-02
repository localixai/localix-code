/**
 * A path written in the transcript, pure: what file it names and at which lines (`a.ts:12`,
 * `a.ts:12:4`, `a.ts:3-9`, `a.ts#L3-L9`, `a.ts#L3`), and the absolute paths to try for it in order:
 * an absolute path or `~/…` as is; anything else against the session's folder first, then each
 * workspace folder.
 */
import { isAbsolute, join, normalize, resolve } from 'node:path'

import type { Lines } from '@localix-code/contracts'

export interface ParsedLink {
  readonly path: string
  readonly lines: Lines | null
}

const HASH_LINES = /#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?$/
const COLON_LINES = /:(\d+)(?:(?::\d+)|(?:-(\d+)))?$/

function spanOf(start: string | undefined, end: string | undefined): Lines | null {
  const first = Number(start)
  if (!Number.isInteger(first) || first < 1) return null
  const last = end === undefined ? first : Number(end)
  return { start: first, end: Number.isInteger(last) && last >= first ? last : first }
}

/** The path and lines a candidate names; null for text that names no path. */
export function parseLink(text: string): ParsedLink | null {
  const trimmed = text.trim().replace(/^[`'"(<]+|[`'")>.,;]+$/g, '')
  const hash = HASH_LINES.exec(trimmed)
  const colon = hash === null ? COLON_LINES.exec(trimmed) : null
  const match = hash ?? colon
  const path = match === null ? trimmed : trimmed.slice(0, match.index)
  if (path.length === 0 || /\s/.test(path) || /^[a-z][\w+.-]*:\/\//i.test(path)) return null
  return { path, lines: match === null ? null : spanOf(match[1], match[2]) }
}

/** The absolute paths to try for `path`, in order, each once. */
export function candidatesFor(
  path: string,
  base: string | null,
  folders: readonly string[],
  home: string,
): readonly string[] {
  if (path === '~' || path.startsWith('~/')) return [join(home, path.slice(1))]
  if (isAbsolute(path)) return [normalize(path)]
  const roots = base === null ? folders : [base, ...folders]
  return [...new Set(roots.map((root) => resolve(root, path)))]
}
