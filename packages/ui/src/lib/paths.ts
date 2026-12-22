/**
 * Paths as the chat shows them: the file's name, its folder, and a path made relative to the
 * session's folder when it lies inside it. Both separators are read, so a Windows path reads too.
 * A path inside a project is localixd's, with `/` alone, and is cut and joined at it.
 */

const SEPARATOR = /[\\/]/

/** The last name in a path: `src/app.ts` → `app.ts`. */
export function basename(path: string): string {
  const parts = path.split(SEPARATOR).filter((part) => part.length > 0)
  return parts.at(-1) ?? path
}

/** Everything before the last name, without a trailing separator; empty for a bare name. */
export function dirname(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut <= 0 ? '' : path.slice(0, cut)
}

/** The folder of a project's path (`/`-separated, as localixd gives it); '' for the project's own. */
export const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** The last name of a project's path. */
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** `name` inside the project's folder `dir` ('' for the project). */
export const joinPath = (dir: string, name: string): string =>
  dir === '' ? name : `${dir}/${name}`

const DRIVE_PREFIX = /^\/?([A-Za-z]):(?=[\\/]|$)/

/** Canonical path for prefix comparison: `/` separators, stripped `/C:` quirk, lowercased drive. */
function comparablePath(raw: string): string {
  const slashed = raw
    .replaceAll('\\', '/')
    .replace(DRIVE_PREFIX, (_m, drive: string) => `${drive.toLowerCase()}:`)
  if (slashed === '/' || /^[a-z]:\/?$/.test(slashed)) {
    return slashed.endsWith('/') ? slashed.slice(0, -1) || '/' : slashed
  }
  return slashed.replace(/\/+$/, '')
}

/** `path` relative to `root` when it lies inside it, otherwise unchanged. */
export function relativeTo(path: string, root: string | null): string {
  if (!root) return path
  const cleanPath = comparablePath(path)
  const base = comparablePath(root)
  if (cleanPath === base) return basename(path)
  const prefix = base === '/' ? '/' : `${base}/`
  if (!cleanPath.startsWith(prefix)) return path
  const normalized = path.replaceAll('\\', '/').replace(/^\/(?=[A-Za-z]:\/)/, '')
  return normalized.slice(prefix.length)
}

/** Shortens a POSIX home prefix (`/Users/name/...`, `/home/name/...`) to `~/...` for calm display. */
export function homePath(path: string): string {
  const shortened = path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')
  return shortened === '' ? path : shortened
}

/** A folder's own name, for a session row or the new-chat picker. */
export function folderName(path: string): string {
  return basename(path) || path
}

/** Whether `path` is one of `folders` or lies inside one (either separator, Windows drive case-insensitive). */
export function inFolders(path: string, folders: readonly string[]): boolean {
  const target = comparablePath(path)
  return folders.some((folder) => {
    const base = comparablePath(folder)
    if (base === '') return false
    if (base === '/') return target.startsWith('/')
    return target === base || target.startsWith(`${base}/`)
  })
}

const TEMPORARY =
  /^(?:(?:\/private)?\/(?:tmp|var\/tmp|var\/folders)|[a-z]:\/users\/[^/]+\/appdata\/local\/temp)\//i

/** Whether `path` lies in a folder a system keeps for what may be cleared at any time. */
export function isTemporary(path: string): boolean {
  return TEMPORARY.test(comparablePath(path))
}

/** Whether `fields` together hold every word of the query, in any order and any case; an empty
 *  query is held by all. A search that tells no accents apart gives it both sides folded
 *  (`fold.ts`). */
export function matchesQuery(query: string, ...fields: readonly string[]): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return true
  const haystack = fields.join(' ').toLowerCase()
  return words.every((word) => haystack.includes(word))
}
