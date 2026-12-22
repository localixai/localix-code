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
