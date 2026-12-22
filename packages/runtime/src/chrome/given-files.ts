/**
 * The files an agent's `upload` names, read from this computer for a page to be given: whole, within
 * a bound, and only from the folders the reader may reach. A file that cannot be given is an
 * error that says which and why, before anything is done in the page.
 */
import type { GivenFile } from '@localix-code/contracts'
import { CHROME_FILE_BYTES, CHROME_FILES_MAX } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'

const MiB = 1024 * 1024

/** A path by its folder and its name, as the daemon reads one; null for one that is not whole. */
function split(path: string): { readonly root: string; readonly name: string } | null {
  if (!/^(\/|[A-Za-z]:[\\/])/.test(path)) return null
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const name = path.slice(at + 1)
  return name === '' ? null : { root: path.slice(0, at) || '/', name }
}

/** Reads each of `paths` by localixd, which reaches what this client's device may. */
export async function givenFiles(
  request: Request,
  paths: readonly string[],
): Promise<readonly GivenFile[]> {
  if (paths.length > CHROME_FILES_MAX)
    throw new Error(`a call gives at most ${CHROME_FILES_MAX} files, not ${paths.length}`)
  return Promise.all(
    paths.map(async (path) => {
      const place = split(path)
      if (place === null) throw new Error(`\`${path}\` is not a whole path: give it from the root`)
      const { root, name } = place
      const read = await request('_ai.localix/files/read', { root, path: name, bytes: true }).catch(
        (error: unknown) => {
          const why = error instanceof Error ? error.message : String(error)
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
