/**
 * One path written in the transcript resolved to a file or folder on disk, pure over an injected
 * lookup: the candidates are tried in `link-candidates.ts`'s order and the first that exists wins;
 * failing that, a bare file name (no folder) is the workspace's one file of that name, if there is
 * exactly one. A text that names nothing here is a miss with a null path, never unanswered.
 */
import type { LinkHit } from '@localix-code/contracts'

import { parseLink } from '@localix-code/runtime'

import { candidatesFor } from './link-candidates.ts'

const ON_DISK = ['file', 'folder', 'none'] as const
export type OnDisk = (typeof ON_DISK)[number]

/** What `onDisk` says for a path; a pure seam for the order the candidates are tried in. */
type Lookup = (path: string) => Promise<OnDisk>

export interface Lookups {
  readonly onDisk: Lookup
  /** The one workspace file with this name; null for none or several. */
  readonly byName: (name: string) => Promise<string | null>
}

const MISS = (text: string): LinkHit => ({ text, path: null, lines: null, folder: false })

/** A bare file name the agent wrote without its folder: no separator, not `~`. */
function isBareName(path: string): boolean {
  return !/[/\\]/.test(path) && path !== '~' && path !== '.' && path !== '..'
}

export async function resolveLink(
  text: string,
  roots: {
    readonly base: string | null
    readonly folders: readonly string[]
    readonly home: string
  },
  lookups: Lookups,
): Promise<LinkHit> {
  const parsed = parseLink(text)
  if (parsed === null) return MISS(text)
  for (const candidate of candidatesFor(parsed.path, roots.base, roots.folders, roots.home)) {
    const found = await lookups.onDisk(candidate)
    if (found !== 'none') {
      return { text, path: candidate, lines: parsed.lines, folder: found === 'folder' }
    }
  }
  if (!isBareName(parsed.path)) return MISS(text)
  const unique = await lookups.byName(parsed.path)
  return unique === null ? MISS(text) : { text, path: unique, lines: parsed.lines, folder: false }
}
