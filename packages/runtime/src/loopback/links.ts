/**
 * Which paths written in a chat's text are files or folders on the daemon's machine, for a page
 * (the web, the phone, the browser's panel): each is read as a link (`parseLink`: a path, then
 * its lines), taken against the folder the chat ran in, and found in a listing of the folder
 * that holds it (`files/list`, each folder listed once per ask). Only paths inside the chat's
 * folder are looked for: a listing elsewhere (the person's Documents, another app's data) could
 * make the system ask the person on the daemon's behalf. Each folder is asked for as a path under
 * the chat's own, never as a root, so localixd refuses one that a symlink leads outside. A path
 * that is not there, is outside, or whose folder cannot be listed, is no link.
 */
import type { LinkHit } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'
import { placeIn } from '../daemon-files.ts'
import { isFolder } from '../entry-kind.ts'
import { parseLink } from '../parse-link.ts'

/** `path` taken against `base`, `.` and `..` read, in full; null when it climbs past the top. */
export function fullPath(base: string, path: string): string | null {
  const parts: string[] = []
  for (const part of (path.startsWith('/') ? path : `${base}/${path}`).split('/')) {
    if (part === '' || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.pop() === undefined) return null
  }
  return `/${parts.join('/')}`
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/'

/** The hits for `candidates`, written in a chat that ran in `base`. */
export async function linkHits(
  request: Request,
  base: string,
  candidates: readonly string[],
): Promise<LinkHit[]> {
  const listed = new Map<string, Promise<ReadonlyMap<string, boolean>>>()
  /** The entries of `dir`, inside `base`, by name, each with whether it is a folder; none when it
   *  is unreadable or leads outside. */
  const entries = (dir: string) => {
    let known = listed.get(dir)
    if (known === undefined) {
      const place = placeIn([base], dir)
      const none = new Map<string, boolean>()
      known =
        place === null
          ? Promise.resolve(none)
          : request('_ai.localix/files/list', { root: place.root, path: place.path }).then(
              (answer) => new Map(answer.entries.map((entry) => [entry.name, isFolder(entry)])),
              () => none,
            )
      listed.set(dir, known)
    }
    return known
  }
  return Promise.all(
    candidates.map(async (text): Promise<LinkHit> => {
      const link = parseLink(text)
      const path = link === null ? null : fullPath(base, link.path)
      const inside = path !== null && path.startsWith(`${base.replace(/\/+$/, '')}/`)
      if (link === null || path === null || !inside) {
        return { text, path: null, lines: null, folder: false }
      }
      const folder = (await entries(parentOf(path))).get(path.slice(path.lastIndexOf('/') + 1))
      return folder === undefined
        ? { text, path: null, lines: null, folder: false }
        : { text, path, lines: link.lines, folder }
    }),
  )
}
