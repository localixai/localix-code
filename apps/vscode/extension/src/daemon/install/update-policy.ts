/**
 * When to look for a newer localixd and what to do about a protocol the daemon does not share,
 * pure: a check is due at most once per six hours (asked on events, never on a timer, S9); a
 * daemon older than this extension's protocol is updated when it is ours and explained when it
 * is not; a newer one needs a newer extension. Whether the latest release can help a daemon that
 * is too old, and whether the extension itself was updated.
 */
import type { InstallKind } from './install-kind.ts'
import { isNewer } from './release.ts'

export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

/** Whether a check is due: never checked, six hours since the last, or a clock set back. */
export function checkDue(lastAt: number | null, now: number): boolean {
  return lastAt === null || now - lastAt >= CHECK_EVERY_MS || now < lastAt
}

const PROTOCOL_MOVES = ['none', 'update', 'npm', 'foreign', 'client'] as const
/**
 * `update`: install the latest of ours; `npm`: update it through npm; `foreign`: the daemon was installed another way, say how
 * to update it (or install ours); `client`: the extension is the older one.
 */
export type ProtocolMove = (typeof PROTOCOL_MOVES)[number]

/** For an older daemon, by how it was installed. */
const OLDER: Readonly<Record<InstallKind, ProtocolMove>> = {
  ours: 'update',
  npm: 'npm',
  other: 'foreign',
}

/**
 * For a daemon that said `daemon`: nothing while it is from `oldest` (the SDK's
 * `OLDEST_DAEMON_PROTOCOL`) to `ours`, the extension when it is newer, else the daemon by how it
 * was installed.
 */
export function protocolMove(
  daemon: number | null,
  ours: number,
  oldest: number,
  kind: InstallKind,
): ProtocolMove {
  if (daemon !== null && daemon >= oldest && daemon <= ours) return 'none'
  if (daemon !== null && daemon > ours) return 'client'
  return OLDER[kind]
}

/**
 * The localixd to install: the latest release when it is `needed` (the SDK's `DAEMON_VERSION`)
 * or newer, else `needed` itself, also when the latest cannot be read. So an install never brings
 * a daemon older than this extension's contract, and a release of the extension needs its daemon
 * released first (`scripts/release-train`).
 */
export function installTarget(latest: string | null, needed: string): string {
  return latest !== null && !isNewer(needed, latest) ? latest : needed
}

/**
 * Whether installing the latest release can help a daemon of `older` version that speaks an older
 * protocol: only a newer release can, since the same version speaks the same protocol. A latest
 * that is not known is tried, and the install says what went wrong.
 */
export function releaseHelps(latest: string | null, older: string): boolean {
  return latest === null || isNewer(latest, older)
}

/** Whether the extension was updated since the last run; a first install is not an update. */
export function wasUpdated(previous: string | null, current: string): boolean {
  return previous !== null && isNewer(current, previous)
}
