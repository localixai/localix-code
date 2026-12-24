/**
 * Where an installed localixd goes, pure, as `install.sh` places it: the verified executable is
 * copied into `~/.localixd/bin` under a temporary name and renamed to `localixd-<version>` (whole,
 * so a running daemon keeps the file it started from), the folder is the owner's alone (0700),
 * older `localixd-*` builds go except the new one and the one the link named before (kept for a
 * rollback), and `~/.local/bin/localixd` is pointed at the new one atomically (`.new`, renamed).
 */
import { join } from 'node:path'

export type Step =
  | { readonly op: 'mkdir'; readonly path: string }
  | { readonly op: 'chmod'; readonly path: string; readonly mode: number }
  | { readonly op: 'copy'; readonly from: string; readonly to: string }
  | { readonly op: 'rename'; readonly from: string; readonly to: string }
  | { readonly op: 'remove'; readonly path: string }
  | { readonly op: 'symlink'; readonly target: string; readonly path: string }

export interface PlanInput {
  readonly home: string
  readonly version: string
  /** The checked executable, in the work folder. */
  readonly staged: string
  /** The names in `~/.localixd/bin` now. */
  readonly existing: readonly string[]
  /** What `~/.local/bin/localixd` points at now, if anything. */
  readonly previous: string | null
  /** Makes the temporary names this run's own. */
  readonly tag: string
}

export interface Plan {
  readonly steps: readonly Step[]
  readonly target: string
  readonly link: string
}

export function binsOf(home: string): string {
  return join(home, '.localixd', 'bin')
}

export function linkOf(home: string): string {
  return join(home, '.local', 'bin', 'localixd')
}

export function placementPlan(input: PlanInput): Plan {
  const daemonHome = join(input.home, '.localixd')
  const bins = binsOf(input.home)
  const target = join(bins, `localixd-${input.version}`)
  const temporary = join(bins, `.localixd-${input.version}.${input.tag}`)
  const link = linkOf(input.home)
  const olds = input.existing
    .filter((name) => name.startsWith('localixd-'))
    .map((name) => join(bins, name))
    .filter((path) => path !== target && path !== input.previous)
  const steps: Step[] = [
    { op: 'mkdir', path: bins },
    { op: 'chmod', path: daemonHome, mode: 0o700 },
    { op: 'copy', from: input.staged, to: temporary },
    { op: 'chmod', path: temporary, mode: 0o755 },
    { op: 'rename', from: temporary, to: target },
    ...olds.map((path): Step => ({ op: 'remove', path })),
    { op: 'mkdir', path: join(input.home, '.local', 'bin') },
    { op: 'remove', path: `${link}.new` },
    { op: 'symlink', target, path: `${link}.new` },
    { op: 'rename', from: `${link}.new`, to: link },
  ]
  return { steps, target, link }
}

/** Whether a found daemon is one this installer placed (and so may replace). */
export function isOurs(realPath: string, home: string): boolean {
  return realPath.startsWith(`${binsOf(home)}/`)
}
