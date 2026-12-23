/**
 * The files an agent's `upload` names, read from this computer for a page to be given: whole, within
 * a bound, and only from the folders the reader may reach; for the agent of one chat that is the
 * chat's own folder, which the daemon holds each path inside by where it really leads. A file that
 * cannot be given is an error that says which and why, before anything is done in the page.
 */
import type { GivenFile } from '@localix-code/contracts'
import { CHROME_FILE_BYTES, CHROME_FILES_MAX } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'
import { placeIn } from '../daemon-files.ts'
import { describeError } from '../log.ts'

const MiB = 1024 * 1024

/** A path by its folder and its name, as the daemon reads one; null for one that is not whole. */
function split(path: string): { readonly root: string; readonly name: string } | null {
  if (!/^(\/|[A-Za-z]:[\\/])/.test(path)) return null
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const name = path.slice(at + 1)
  return name === '' ? null : { root: path.slice(0, at) || '/', name }
}

/** A path of Windows as one that begins at a root, its drive in one case and its slashes one kind. */
const slashed = (path: string): string =>
  /^[A-Za-z]:[\\/]/.test(path)
    ? `/${path.slice(0, 1).toUpperCase()}${path.slice(1).replaceAll('\\', '/')}`
    : path

/** `path` as the daemon is asked for it inside the folder `within`; refused when it is not there. */
function inside(within: string, path: string): { readonly root: string; readonly path: string } {
  const place = placeIn([slashed(within)], slashed(path))
  if (place === null)
    throw new Error(
      `\`${path}\` is outside this chat's folder (${within}): a page is given files from it alone`,
    )
  return { root: within, path: place.path }
}

/** Reads each of `paths` by localixd, which reaches what this client's device may; with `within`,
 *  only from that folder, a path outside it refused before any is read. */
export async function givenFiles(
  request: Request,
  paths: readonly string[],
  within?: string,
): Promise<readonly GivenFile[]> {
  if (paths.length > CHROME_FILES_MAX)
    throw new Error(`a call gives at most ${CHROME_FILES_MAX} files, not ${paths.length}`)
  const wanted = paths.map((path) => {
    const place = split(path)
    if (place === null) throw new Error(`\`${path}\` is not a whole path: give it from the root`)
    const { root, name } = place
    return { path, name, at: within === undefined ? { root, path: name } : inside(within, path) }
  })
  return Promise.all(
    wanted.map(async ({ path, name, at }) => {
      const read = await request('_ai.localix/files/read', { ...at, bytes: true }).catch(
        (error: unknown) => {
          const why = describeError(error)
          throw new Error(`\`${path}\` cannot be read: ${why}`, { cause: error })
        },
      )
      if (read.data === undefined)
        throw new Error(
          `\`${path}\` is ${(read.size / MiB).toFixed(1)} MB: a page is given files of at most ${CHROME_FILE_BYTES / MiB} MB`,
        )
      return { path, name, data: read.data }
    }),
  )
}
