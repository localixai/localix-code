/**
 * Before the rig's tests (`bun run test:relay`): cargo builds the daemon and its `web-rig` once,
 * and both are copied to a folder of this run. A daemon follows the file it runs from and
 * retires when it is replaced, so no test may run one out of `target/`, which any later build
 * rewrites; the copies stay put until the run ends.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const DAEMON_DIR = resolve(import.meta.dirname, '../../../../localixd')

/** The timings (`bench:relay`) run the daemon as it ships, built for release. */
const RELEASE = process.env['LOCALIX_RIG_RELEASE'] === '1'

export default function setup(): () => void {
  execFileSync(
    'cargo',
    [
      'build',
      '-p',
      'localixd',
      '-p',
      'localixd-conformance',
      '--bin',
      'localixd',
      '--bin',
      'web-rig',
      ...(RELEASE ? ['--release'] : []),
    ],
    { cwd: DAEMON_DIR, stdio: 'inherit' },
  )
  const bin = mkdtempSync(join(tmpdir(), 'localix-rig-'))
  for (const name of ['localixd', 'web-rig']) {
    copyFileSync(
      join(DAEMON_DIR, RELEASE ? 'target/release' : 'target/debug', name),
      join(bin, name),
    )
  }
  process.env['LOCALIX_RIG_BIN'] = bin
  return () => rmSync(bin, { recursive: true, force: true })
}
