/**
 * The absolute paths to try for a path written in the transcript, in order: an absolute path or
 * `~/…` as is; anything else against the session's folder first, then each workspace folder.
 */
import { isAbsolute, join, normalize, resolve } from 'node:path'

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
