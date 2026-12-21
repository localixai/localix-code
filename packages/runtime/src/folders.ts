/**
 * Choosing a folder to open as a project (the phone's and the web's), over localixd's `files/list` of the folder itself (a
 * root is any absolute folder the device may read): its subfolders by name, with hidden folders
 * and the ones nobody opens as a project (dependencies, build output) left out, the crumbs from
 * the system's root down to it (the home said as `~`), the folder above, and the folders a
 * server's chats were in.
 */
import type { SessionRow } from '@localix-code/contracts'
import type { Request } from './daemon-files.ts'
import { IGNORED_NAMES } from './mentions/mention-glob.ts'
import type { FolderState } from './workspace.ts'
import { folderOf } from './workspace.ts'

export interface Folder {
  readonly name: string
  readonly path: string
}

const IGNORED: ReadonlySet<string> = new Set(IGNORED_NAMES)

const DRIVE_ROOT = /^[A-Za-z]:$/

const normalized = (path: string): string => path.replaceAll('\\', '/')

const trimmed = (path: string): string => {
  const clean = normalized(path)
  if (clean === '/' || DRIVE_ROOT.test(clean)) return clean
  const stripped = clean.replace(/\/+$/, '')
  return stripped === '' ? '/' : stripped
}

const rootPrefix = (path: string): string => {
  const first = trimmed(path).split('/')[0] ?? ''
  return DRIVE_ROOT.test(first) ? first : '/'
}

const joined = (folder: string, name: string): string => {
  const base = trimmed(folder)
  return base === '/' ? `/${name}` : `${base}/${name}`
}

/** The last part of a path; the root is `/` (or `C:/` on Windows). */
export const folderName = (path: string): string => {
  const clean = trimmed(path)
  if (DRIVE_ROOT.test(clean)) return `${clean}/`
  return clean.split('/').pop() || '/'
}

/** The folder holding `path`; none above the root. */
export function parentFolder(path: string): string | null {
  const at = trimmed(path)
  if (at === '/' || DRIVE_ROOT.test(at)) return null
  const cut = at.lastIndexOf('/')
  if (cut <= 0) return '/'
  const above = at.slice(0, cut)
  return DRIVE_ROOT.test(above) ? `${above}/` : above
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
  const head = first[0]
  if (head !== undefined && DRIVE_ROOT.test(head)) {
    if (depth === 0) return '/'
    return depth === 1 ? `${head}/` : first.slice(0, depth).join('/')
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

/** Whether an entry of `files/list` is a folder, read from the daemon's kinds. */
const FOLDER: Readonly<Record<string, boolean>> = { dir: true }
const isFolder = (entry: { readonly kind: string }): boolean => FOLDER[entry.kind] === true

/** What a folder browser's tree shows of a `files/list` answer: its folders and files by name,
 *  folders first, with the hidden ones and the folders nobody opens as a project left out. */
export function shownEntries(answer: unknown): FolderState {
  const state = folderOf(answer)
  const entries = (state.entries ?? [])
    .filter((entry) => !entry.name.startsWith('.') && !(isFolder(entry) && IGNORED.has(entry.name)))
    .toSorted(
      (a, b) =>
        Number(isFolder(b)) - Number(isFolder(a)) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    )
  return { ...state, entries }
}

/** The crumbs from the root down to `path`, each with the folder it leads to. */
export function folderCrumbs(path: string): readonly Folder[] {
  const root = rootPrefix(path)
  const parts = trimmed(path)
    .split('/')
    .filter((part) => part.length > 0)
  if (DRIVE_ROOT.test(root)) {
    const rest = parts.slice(1)
    return [
      { name: `${root}/`, path: `${root}/` },
      ...rest.map((name, at) => ({ name, path: `${root}/${rest.slice(0, at + 1).join('/')}` })),
    ]
  }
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

/**
 * One path reader for every folder browser (the dialog, the sheet's tree): a folder's folders,
 * what its tree shows of it (`list`), its name, and its steps, the real path from the root, with the machine's `home` and
 * what is under it said from `~` as a shell says it.
 */
export function folderBrowser(request: Request, home?: string | null) {
  const own = home ? trimmed(home) : null
  function steps(path: string) {
    const all = folderCrumbs(path)
    const at = own === null ? -1 : all.findIndex((step) => step.path === own)
    if (at < 0) return all
    return [{ name: '~', path: all[at]?.path ?? '/' }, ...all.slice(at + 1)]
  }
  return {
    steps,
    name: folderName,
    read: async (root: string) =>
      subfolders(root, await request('_ai.localix/files/list', { root, path: '' })),
    list: async (root: string) =>
      shownEntries(await request('_ai.localix/files/list', { root, path: '' })),
  }
}
