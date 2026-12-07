/**
 * What a localixd release is, read as the daemon's `install.sh` reads it: the system's build name
 * (Rosetta takes the native build; which systems have one, the sums say), what counts as a version, a build's hash in
 * the sums, which version is newer, the signers line, the release key held to the script's own,
 * where a build is placed, and the restart that waits for no turn to run.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { isOurs, placementPlan } from '../src/daemon/install/placement.ts'
import {
  builtSystems,
  isNewer,
  listed,
  parseVersion,
  RELEASE_KEY,
  signersLine,
  systemName,
} from '../src/daemon/install/release.ts'
import { RestartGate } from '../src/daemon/install/restart-gate.ts'

const INSTALL_SH = join(import.meta.dir, '..', '..', '..', '..', '..', 'localixd', 'install.sh')

describe('a release', () => {
  test('names the system as a build does', () => {
    expect(systemName('darwin', 'arm64', false)).toBe('darwin-arm64')
    expect(systemName('darwin', 'x64', false)).toBe('darwin-x64')
    expect(systemName('darwin', 'x64', true)).toBe('darwin-arm64')
    expect(systemName('linux', 'x64', false)).toBe('linux-x64')
    expect(systemName('linux', 'arm64', false)).toBe('linux-arm64')
    // Whether a system has a build is the release's to say, not this table's.
    expect(systemName('win32', 'arm64', false)).toBe('win32-arm64')
    expect(systemName('linux', 'ia32', false)).toBe('linux-ia32')
  })

  test('lists the systems a release has builds for, from its sums', () => {
    const sums = [
      'n  THIRD_PARTY_NOTICES.txt',
      'a  localixd-0.6.1-darwin-arm64.gz',
      'b  localixd-0.6.1-linux-x64.gz',
      'c  localixd-0.6.0-win32-x64.gz',
      'd  localixd-0.6.1-../x.gz',
    ].join('\n')
    expect(builtSystems(sums, '0.6.1')).toEqual(['darwin-arm64', 'linux-x64'])
  })

  test('takes only three numbers as a version', () => {
    expect(parseVersion('0.1.0\n')).toBe('0.1.0')
    expect(parseVersion(' 12.3.45 \nmore')).toBe('12.3.45')
    for (const bad of ['', '0.1', '0.1.0-rc1', '../0.1.0', '0.1.0/x', 'v0.1.0', '<html>']) {
      expect(parseVersion(bad)).toBeNull()
    }
  })

  test("finds a build's hash in the sums", () => {
    const sums = 'aaa  localixd-0.1.0-darwin-arm64.gz\nbbb  localixd-0.1.0-linux-x64.gz\nccc x y\n'
    expect(listed(sums, 'localixd-0.1.0-linux-x64.gz')).toBe('bbb')
    expect(listed(sums, 'localixd-0.1.0-linux-arm64.gz')).toBeNull()
    expect(listed(sums, 'y')).toBeNull()
  })

  test('compares versions by number', () => {
    expect(isNewer('0.1.10', '0.1.9')).toBe(true)
    expect(isNewer('1.0.0', '0.9.9')).toBe(true)
    expect(isNewer('0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('0.1.0', '0.2.0')).toBe(false)
    expect(isNewer('junk', '0.1.0')).toBe(false)
  })

  test('verifies with the release key in its namespace', () => {
    expect(signersLine()).toBe(`localixd-release namespaces="localixd-release" ${RELEASE_KEY}\n`)
  })

  test.skipIf(!existsSync(INSTALL_SH))("holds the release key to install.sh's", () => {
    const line = readFileSync(INSTALL_SH, 'utf8')
      .split('\n')
      .find((text) => text.startsWith('RELEASE_KEY='))
    expect(line).toBe(`RELEASE_KEY="${RELEASE_KEY}"`)
  })
})

describe('the placement', () => {
  const plan = placementPlan({
    home: '/h',
    version: '0.2.0',
    staged: '/w/localixd',
    existing: ['localixd-0.0.9', 'localixd-0.1.0', 'localixd-0.2.0', 'notes'],
    previous: '/h/.localixd/bin/localixd-0.1.0',
    tag: 't',
  })

  test('moves the build in whole under a temporary name', () => {
    expect(plan.target).toBe('/h/.localixd/bin/localixd-0.2.0')
    expect(plan.steps.slice(0, 5)).toEqual([
      { op: 'mkdir', path: '/h/.localixd/bin' },
      { op: 'chmod', path: '/h/.localixd', mode: 0o700 },
      { op: 'copy', from: '/w/localixd', to: '/h/.localixd/bin/.localixd-0.2.0.t' },
      { op: 'chmod', path: '/h/.localixd/bin/.localixd-0.2.0.t', mode: 0o755 },
      { op: 'rename', from: '/h/.localixd/bin/.localixd-0.2.0.t', to: plan.target },
    ])
  })

  test('keeps the new build and the one linked before', () => {
    const removed = plan.steps.flatMap((step) =>
      'path' in step && step.op === 'remove' ? [step.path] : [],
    )
    expect(removed).toEqual(['/h/.localixd/bin/localixd-0.0.9', '/h/.local/bin/localixd.new'])
  })

  test('swaps the link atomically', () => {
    expect(plan.steps.slice(-3)).toEqual([
      { op: 'remove', path: '/h/.local/bin/localixd.new' },
      { op: 'symlink', target: plan.target, path: '/h/.local/bin/localixd.new' },
      { op: 'rename', from: '/h/.local/bin/localixd.new', to: '/h/.local/bin/localixd' },
    ])
  })

  test('replaces only a daemon it placed', () => {
    expect(isOurs('/h/.localixd/bin/localixd-0.1.0', '/h')).toBe(true)
    expect(isOurs('/opt/homebrew/bin/localixd', '/h')).toBe(false)
    expect(isOurs('/h/.localixd/binx/localixd', '/h')).toBe(false)
  })
})

describe('the restart after an update', () => {
  test('waits until no turn runs', () => {
    let restarts = 0
    const gate = new RestartGate(() => (restarts += 1))
    gate.status(2)
    gate.want()
    expect(restarts).toBe(0)
    gate.status(1)
    expect(restarts).toBe(0)
    gate.status(0)
    expect(restarts).toBe(1)
    gate.status(0)
    expect(restarts).toBe(1)
  })
})
