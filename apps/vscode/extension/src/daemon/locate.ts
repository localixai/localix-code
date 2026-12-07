/**
 * Finding `localixd` and the tools beside it on this machine: the search orders of
 * `find-binary.ts` and `tool-command.ts` over the extension host's real environment, a place
 * counting only when it is an executable file.
 */
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter } from 'node:path'

import type { Found } from './find-binary.ts'
import { candidates, findBinary } from './find-binary.ts'
import { searchPath } from './shell-path.ts'
import type { ToolCommand } from './tool-command.ts'
import { resolveTool } from './tool-command.ts'

/**
 * A program (`npm`, `npx`) on the search `PATH`, or in `near` first, as the command line that
 * runs it with no shell (`tool-command.ts`); null when none is.
 */
export async function locateTool(
  name: string,
  near: string | null = null,
): Promise<ToolCommand | null> {
  const dirs = [...(near === null ? [] : [near]), ...(await searchPath()).split(delimiter)]
  return resolveTool(name, {
    platform: process.platform,
    dirs: dirs.filter((dir) => dir.length > 0),
    pathExt: process.env['PATHEXT'] ?? '',
    isFile: isExecutable,
  })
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
