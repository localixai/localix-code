/**
 * Where `localixd` is looked for, in order: the `localix.daemonPath` setting, every folder of
 * `PATH`, then the two places the installer writes (`~/.local/bin`, `~/.localixd/bin`). Pure but
 * for the probe, which the caller passes, so the order is tested without a file system.
 */
import { join } from 'node:path'

export interface SearchEnv {
  /** `localix.daemonPath`; empty means search. */
  readonly setting: string
  /** The `PATH` variable as the extension host has it. */
  readonly pathVar: string
  readonly home: string
  readonly platform: string
  /** `:` or `;`. */
  readonly delimiter: string
}

export type Found =
  | { readonly found: true; readonly path: string }
  | { readonly found: false; readonly searched: readonly string[] }

/** `~` and `~/x` in a setting are the home folder. */
export function expandHome(path: string, home: string): string {
  if (path === '~') return home
  if (path.startsWith('~/')) return join(home, path.slice(2))
  return path
}

/** Every place to try, in order, without repeats. */
export function candidates(env: SearchEnv): readonly string[] {
  const name = env.platform === 'win32' ? 'localixd.exe' : 'localixd'
  const setting = env.setting.trim()
  const list = [
    ...(setting.length > 0 ? [expandHome(setting, env.home)] : []),
    ...env.pathVar
      .split(env.delimiter)
      .filter((dir) => dir.length > 0)
      .map((dir) => join(expandHome(dir, env.home), name)),
    join(env.home, '.local', 'bin', name),
    join(env.home, '.localixd', 'bin', name),
  ]
  return [...new Set(list)]
}

/** The first candidate the probe calls executable, or every place searched. */
export async function findBinary(
  list: readonly string[],
  isExecutable: (path: string) => Promise<boolean>,
): Promise<Found> {
  for (const path of list) {
    if (await isExecutable(path)) return { found: true, path }
  }
  return { found: false, searched: list }
}
