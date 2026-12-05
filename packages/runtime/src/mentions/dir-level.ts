/**
 * The `@` list's folder level, shared by every host: a folder's entries as rows (folders first,
 * each attaching and leading in, then files, ignored names out) and the crumbs from the workspace
 * folder down to it. No platform module: the phone's host runs in a browser, so a path's separator
 * is read from the path itself (a Windows path keeps its `\`).
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

import { IGNORED_NAMES } from './mention-glob.ts'
import { basename } from './paths.ts'
import { encodeScope } from './scope.ts'

/** One entry of a folder: its name and whether it is a folder itself. */
export interface DirEntry {
  readonly name: string
  readonly folder: boolean
}

const IGNORED: ReadonlySet<string> = new Set(IGNORED_NAMES)

/** The separator `path` is written with: `\` only for a path with no `/` in it. */
const separatorOf = (path: string): string =>
  path.includes('\\') && !path.includes('/') ? '\\' : '/'

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path)

/** `name` inside the folder `path`. */
export const joinPath = (path: string, name: string): string => {
  const base = trimmed(path)
  return base.endsWith('/') || base.endsWith('\\') ? base + name : base + separatorOf(base) + name
}

const byName = (a: DirEntry, b: DirEntry): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

/** A folder's entries as rows: folders first (each attaches and leads in), then files, by name. */
export function dirRows(path: string, entries: readonly DirEntry[]): readonly Suggestion[] {
  const kept = entries.filter((entry) => !IGNORED.has(entry.name))
  const folders = kept.filter((entry) => entry.folder).toSorted(byName)
  const files = kept.filter((entry) => !entry.folder).toSorted(byName)
  return [
    ...folders.map((entry): Suggestion => {
      const full = joinPath(path, entry.name)
      return {
        ref: { kind: 'folder', path: full },
        scope: encodeScope({ level: 'dir', path: full }),
        label: entry.name,
        detail: '',
        group: 'folders',
        icon: 'folder',
      }
    }),
    ...files.map((entry): Suggestion => ({
      ref: { kind: 'file', path: joinPath(path, entry.name), lines: null },
      scope: null,
      label: entry.name,
      detail: '',
      group: 'files',
      icon: 'file',
    })),
  ]
}

/** Whether `path` is `root` or inside it. */
const within = (path: string, root: string): boolean => {
  const base = trimmed(root)
  return path === base || path.startsWith(base + separatorOf(base))
}

/** The crumbs from the workspace folder holding `path` down to it; a path outside is one crumb. */
export function dirCrumbs(
  path: string,
  roots: readonly { readonly name: string; readonly path: string }[],
): readonly Crumb[] {
  const at = trimmed(path)
  const root = roots.find((candidate) => within(at, candidate.path))
  if (root === undefined)
    return [{ scope: encodeScope({ level: 'dir', path: at }), label: basename(at) || at }]
  let walked = trimmed(root.path)
  const crumbs: Crumb[] = [{ scope: encodeScope({ level: 'dir', path: walked }), label: root.name }]
  for (const segment of at
    .slice(walked.length)
    .split(/[\\/]/)
    .filter((part) => part.length > 0)) {
    walked = joinPath(walked, segment)
    crumbs.push({ scope: encodeScope({ level: 'dir', path: walked }), label: segment })
  }
  return crumbs
}
