/**
 * Choosing a folder to open as a project, over localixd's `files/list` of the folder itself (a
 * root is any absolute folder the device may read): its subfolders by name, with hidden folders
 * and the ones nobody opens as a project (dependencies, build output) left out, the crumbs from
 * the system's root down to it, the folder above, and the folders a server's chats were in.
 */
import type { SessionRow } from '@localix-code/contracts'
import { IGNORED_NAMES } from '@localix-code/runtime'

export interface Folder {
  readonly name: string
  readonly path: string
}

const IGNORED: ReadonlySet<string> = new Set(IGNORED_NAMES)

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)

const joined = (folder: string, name: string): string =>
  folder === '/' ? `/${name}` : `${trimmed(folder)}/${name}`

/** The last part of a path; the root is `/`. */
export const folderName = (path: string): string => trimmed(path).split('/').pop() || '/'

/** The folder holding `path`; none above the root. */
export function parentFolder(path: string): string | null {
  const at = trimmed(path)
  if (at === '/') return null
  const cut = at.lastIndexOf('/')
  return cut <= 0 ? '/' : at.slice(0, cut)
}

/** The folders of a `files/list` answer for `folder`, by name, as their absolute paths. */
export function subfolders(folder: string, answer: unknown): readonly Folder[] {
  const entries = (answer as { readonly entries?: unknown } | null)?.entries
  if (!Array.isArray(entries)) return []
  return entries
    .flatMap((entry: unknown): Folder[] => {
      const { name, kind } = (entry ?? {}) as { readonly name?: unknown; readonly kind?: unknown }
      if (kind !== 'dir' || typeof name !== 'string') return []
      if (name.startsWith('.') || IGNORED.has(name)) return []
      return [{ name, path: joined(folder, name) }]
    })
    .toSorted((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** The crumbs from `/` down to `path`, each with the folder it leads to. */
export function folderCrumbs(path: string): readonly Folder[] {
  const parts = trimmed(path)
    .split('/')
    .filter((part) => part.length > 0)
  return [
    { name: '/', path: '/' },
    ...parts.map((name, at) => ({ name, path: `/${parts.slice(0, at + 1).join('/')}` })),
  ]
}

/** The folders the chats were in, the open project first, each once. */
export function chatFolders(current: string, rows: readonly SessionRow[]): readonly string[] {
  const seen = new Set([current])
  for (const row of rows) if (row.cwd) seen.add(row.cwd)
  return [...seen]
}
