/**
 * The `PATH` to look up `localixd`, `npm` and `npx` in. An editor started from the Dock gets the
 * system's short `PATH`, without the version managers' shims (nvm, fnm, volta) a terminal has; so
 * once a run the person's login shell is asked for its `PATH` (`$SHELL -lc 'printf %s "$PATH"'`,
 * three seconds at most) and its folders are added after the editor's own. This is the one place
 * the extension runs a shell: read-only, a fixed command, never anything of the person's input.
 */
import { delimiter } from 'node:path'

import { runLiteral } from './install/spawn-literal.ts'

const SHELL_TIMEOUT_MS = 3000

/** The `PATH` the shell printed: its output's last line (a login banner may come first). */
export function parseShellPath(stdout: string): string | null {
  const last = (stdout.split('\n').at(-1) ?? '').trim()
  return last.includes('/') && !last.includes('\0') ? last : null
}

/** The editor's folders first, then the shell's that it lacks. */
export function mergePaths(own: string, shell: string | null, separator: string): string {
  const dirs = own.split(separator).filter((dir) => dir.length > 0)
  const extra = (shell ?? '')
    .split(separator)
    .filter((dir) => dir.length > 0 && !dirs.includes(dir))
  return [...dirs, ...extra].join(separator)
}

let resolved: string | null = null
let inFlight: Promise<string> | null = null

async function askShell(): Promise<string | null> {
  if (process.platform === 'win32') return null
  const shell = process.env['SHELL'] ?? '/bin/sh'
  const ran = await runLiteral(shell, ['-lc', 'printf %s "$PATH"'], { timeoutMs: SHELL_TIMEOUT_MS })
  return ran.code === 0 ? parseShellPath(ran.stdout) : null
}

/**
 * The search `PATH`: the editor's, widened by the login shell's. A successful shell answer is
 * cached for the run; a timeout or failure returns the editor's `PATH` without caching so a
 * later locate can retry once the system is less busy.
 */
export function searchPath(): Promise<string> {
  if (resolved !== null) return Promise.resolve(resolved)
  if (process.platform === 'win32') {
    resolved = process.env['PATH'] ?? ''
    return Promise.resolve(resolved)
  }
  inFlight ??= askShell()
    .catch(() => null)
    .then((shell) => {
      const merged = mergePaths(process.env['PATH'] ?? '', shell, delimiter)
      if (shell !== null) resolved = merged
      return merged
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}

/** The environment a child gets: the editor's, with the search `PATH` (so `node` is found). */
export async function childEnv(): Promise<NodeJS.ProcessEnv> {
  return { ...process.env, PATH: await searchPath() }
}
