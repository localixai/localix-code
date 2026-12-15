/**
 * Before the rig's tests (`bun run test:relay`): cargo builds the daemon, its `web-rig` and the
 * test kit's agents once, and the first two are copied to a folder of this run. A daemon follows
 * the file it runs from and retires when it is replaced, so no test may run one out of `target/`,
 * which any later build rewrites; the copies stay put until the run ends.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const DAEMON_DIR = resolve(import.meta.dirname, '../../../../localixd')

/** The timings (`bench:relay`) run the daemon as it ships, built for release. */
const RELEASE = process.env['LOCALIX_RIG_RELEASE'] === '1'

export default function setup(): () => void {
  const profile = RELEASE ? ['--release'] : []
  const cargo = (args: string[]) =>
    execFileSync('cargo', ['build', ...args, ...profile], { cwd: DAEMON_DIR, stdio: 'inherit' })
  cargo(['-p', 'localixd', '-p', 'localixd-conformance', '--bin', 'localixd', '--bin', 'web-rig'])
  // Each rig's start builds the test kit's agents by the same command (the conformance crate's
  // `agents.rs`) before it says ready: built here first, that is a check of a second, where a
  // cold target folder would spend minutes of the first test of every worker in it.
  cargo(['-p', 'localixd-testkit', '--bins'])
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
