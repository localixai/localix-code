/**
 * Choosing a folder to open as a project (the phone's and the web's), over localixd's `files/list` of the folder itself (a
 * root is any absolute folder the device may read): its subfolders by name, with hidden folders
 * and the ones nobody opens as a project (dependencies, build output) left out, the crumbs from
 * the system's root down to it, the folder above, and the folders a server's chats were in.
 */
import type { SessionRow } from '@localix-code/contracts'
import type { Request } from './daemon-files.ts'
import { IGNORED_NAMES } from './mentions/mention-glob.ts'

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

/**
 * The deepest folder holding every one of `paths`, none for no paths: where a machine whose home
 * is not known starts the folder browser, beside the projects it lists.
 */
export function commonFolder(paths: readonly string[]): string | null {
  const split = paths.map((path) => trimmed(path).split('/').filter(Boolean))
  const [first] = split
  if (first === undefined) return null
  let depth = first.length
  for (const other of split) {
    let at = 0
    while (at < depth && at < other.length && other[at] === first[at]) at += 1
    depth = at
  }
  return `/${first.slice(0, depth).join('/')}`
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

/** One path reader for the browser popover and the phone sheet. */
export function folderBrowser(request: Request, collection?: string) {
  function steps(path: string) {
    const all = folderCrumbs(path)
    if (!collection) return all
    const start = all.findIndex((step) => step.path === collection)
    return [{ name: 'Projects', path: collection }, ...(start < 0 ? [] : all.slice(start + 1))]
  }
  return {
    steps,
    collection,
    name: folderName,
    read: async (root: string) =>
      subfolders(root, await request('_ai.localix/files/list', { root, path: '' })),
  }
}
