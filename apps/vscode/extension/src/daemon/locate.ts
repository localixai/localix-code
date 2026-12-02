/**
 * Finding `localixd` on this machine: the search order of `find-binary.ts` over the extension
 * host's real environment, a place counting only when it is an executable file.
 */
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

import type { Found } from './find-binary.ts'
import { candidates, findBinary } from './find-binary.ts'
import { searchPath } from './shell-path.ts'

/** A program (`npm`, `npx`) on the search `PATH`, or in `near` first; null when none is. */
export async function locateTool(name: string, near: string | null = null): Promise<string | null> {
  const dirs = [...(near === null ? [] : [near]), ...(await searchPath()).split(delimiter)]
  const found = await findBinary(
    dirs.filter((dir) => dir.length > 0).map((dir) => join(dir, name)),
    isExecutable,
  )
  return found.found ? found.path : null
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK)
    return (await stat(path)).isFile()
  } catch {
    // Not there, or not executable: the search goes on to the next place.
    return false
  }
}

export async function locateDaemon(setting: string): Promise<Found> {
  const list = candidates({
    setting,
    pathVar: await searchPath(),
    home: homedir(),
    platform: process.platform,
    delimiter,
  })
  return findBinary(list, isExecutable)
}
