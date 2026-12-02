/**
 * Paths as the chat shows them: the file's name, its folder, and a path made relative to the
 * session's folder when it lies inside it. Both separators are read, so a Windows path reads too.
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

/** `path` relative to `root` when it lies inside it, otherwise unchanged. */
export function relativeTo(path: string, root: string | null): string {
  if (!root) return path
  const base = root.replace(/[\\/]+$/, '')
  if (path === base) return basename(path)
  const inside = path.startsWith(`${base}/`) || path.startsWith(`${base}\\`)
  return inside ? path.slice(base.length + 1) : path
}

/** A folder's own name, for a session row or the new-chat picker. */
export function folderName(path: string): string {
  return basename(path) || path
}

/** Whether `path` is one of `folders` or lies inside one (either separator). */
export function inFolders(path: string, folders: readonly string[]): boolean {
  return folders.some((folder) => {
    const base = folder.replace(/[\\/]+$/, '')
    return path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}\\`)
  })
}

/** Rows whose title or folder holds every word of the query, in their order. */
export function matchesQuery(query: string, ...fields: readonly string[]): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return true
  const haystack = fields.join(' ').toLowerCase()
  return words.every((word) => haystack.includes(word))
}
