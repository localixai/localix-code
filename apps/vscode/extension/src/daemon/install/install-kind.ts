/**
 * How the found `localixd` was installed, pure, from its real path: `ours` (under
 * `~/.localixd/bin`, placed by this extension or the install script), `npm` (the `localixd`
 * package or one of its native builds in a `node_modules`), or `other` (a package manager, a
 * build of one's own). Only ours is replaced by a download; npm's is updated through npm.
 */
import { isOurs } from './placement.ts'

const INSTALL_KINDS = ['ours', 'npm', 'other'] as const
export type InstallKind = (typeof INSTALL_KINDS)[number]

const NPM = /[\\/]node_modules[\\/](?:localixd|@localix-ai[\\/]localixd-[^\\/]+)[\\/]/

export function installKind(realPath: string, home: string): InstallKind {
  if (isOurs(realPath, home)) return 'ours'
  return NPM.test(realPath) ? 'npm' : 'other'
}

const RUNNERS = ['installed', 'download', 'npx', 'missing', 'unsupported'] as const
/**
 * How the daemon is run: the binary found, one downloaded now, through npx, not at all, or not at
 * all because the release has no build for this system (npm's platform packages are built from
 * the same release, so npx would only fetch one that cannot start).
 */
export type Runner = (typeof RUNNERS)[number]

/** An installed binary always wins; npx only when nothing is installed and the download failed. */
export function chooseRunner(facts: {
  readonly found: boolean
  readonly downloaded: boolean
  readonly npx: boolean
  /** Whether the release has a build for this system; true while that is not known. */
  readonly published: boolean
}): Runner {
  if (facts.found) return 'installed'
  if (facts.downloaded) return 'download'
  if (!facts.published) return 'unsupported'
  return facts.npx ? 'npx' : 'missing'
}
