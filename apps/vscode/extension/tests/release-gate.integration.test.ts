/**
 * The release workflow's two shell checks, run against a stand-in `curl`: `daemon-released.sh`
 * (the localixd the extension is built for is on dl.localix.ai and npm before anything is
 * published) and `is-listed.sh` (the published version is seen from outside, retried while a
 * marketplace validates it). The stand-in answers from the environment, so no test reaches a
 * network.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scripts = join(import.meta.dir, '..', 'scripts')
let work = ''
let sdk = ''

/** A `curl` that answers by the address: the exit code and body each address is given by env. */
const STAND_IN = `#!/usr/bin/env bash
url=""
for arg in "$@"; do case "$arg" in http*) url="$arg" ;; esac; done
echo "$url" >> "$STUB_LOG"
case "$url" in
  */SHA256SUMS) [ "\${STUB_SUMS:-0}" = 0 ] || exit 22 ;;
  */latest) printf '%s\\n' "\${STUB_LATEST:-0.6.1}" ;;
  https://registry.npmjs.org/*) [ "\${STUB_NPM:-0}" = 0 ] || exit 22 ;;
  *extensionquery*) printf '%s' "\${STUB_GALLERY:-}" ;;
  https://open-vsx.org/*) [ "\${STUB_OVSX:-0}" = 0 ] || exit 22 ;;
  *) exit 6 ;;
esac
`

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'release-gate-'))
  writeFileSync(join(work, 'curl'), STAND_IN)
  chmodSync(join(work, 'curl'), 0o755)
  sdk = join(work, 'package.json')
  writeFileSync(sdk, JSON.stringify({ name: '@localix-ai/localixd-sdk', version: '0.6.1' }))
})

afterAll(() => rmSync(work, { recursive: true, force: true }))

function run(script: string, args: readonly string[], env: Record<string, string> = {}) {
  const log = join(work, 'log')
  writeFileSync(log, '')
  const done = Bun.spawnSync(['bash', join(scripts, script), ...args], {
    env: {
      PATH: `${work}:${process.env['PATH'] ?? ''}`,
      STUB_LOG: log,
      LISTED_TRIES: '3',
      LISTED_PAUSE: '0',
      ...env,
    },
  })
  return {
    code: done.exitCode,
    out: done.stdout.toString() + done.stderr.toString(),
    // Read now: a read left pending for a test that never looks at it would end after afterAll
    // removed the folder, as an error between tests.
    log: readFileSync(log, 'utf8'),
  }
}

describe('daemon-released.sh', () => {
  test('passes when the SDK’s version is on dl.localix.ai and npm and latest is not older', () => {
    const result = run('daemon-released.sh', [sdk])
    expect(result.code).toBe(0)
    const asked = result.log
    expect(asked).toContain('https://dl.localix.ai/localixd/0.6.1/SHA256SUMS')
    expect(asked).toContain('https://registry.npmjs.org/localixd/0.6.1')
  })

  test('passes when latest is newer than the version the extension is built for', () => {
    expect(run('daemon-released.sh', [sdk], { STUB_LATEST: '0.7.0' }).code).toBe(0)
  })

  test('fails, naming the daemon to release first, when dl.localix.ai lacks the version', () => {
    const result = run('daemon-released.sh', [sdk], { STUB_SUMS: '22' })
    expect(result.code).toBe(1)
    expect(result.out).toContain('localixd 0.6.1 is not on dl.localix.ai')
    expect(result.out).toContain('localixd-v0.6.1')
  })

  test('fails when latest is older than the version, since the extension installs latest', () => {
    const result = run('daemon-released.sh', [sdk], { STUB_LATEST: '0.5.9' })
    expect(result.code).toBe(1)
    expect(result.out).toContain('latest is 0.5.9')
  })

  test('compares versions as numbers: 0.10.0 is newer than 0.9.0', () => {
    writeFileSync(sdk, JSON.stringify({ version: '0.9.0' }))
    const result = run('daemon-released.sh', [sdk], { STUB_LATEST: '0.10.0' })
    writeFileSync(sdk, JSON.stringify({ version: '0.6.1' }))
    expect(result.code).toBe(0)
  })

  test('fails when npm lacks the version', () => {
    const result = run('daemon-released.sh', [sdk], { STUB_NPM: '22' })
    expect(result.code).toBe(1)
    expect(result.out).toContain('is not on npm')
  })

  test('fails on a manifest with no version', () => {
    writeFileSync(join(work, 'bad.json'), '{}')
    expect(run('daemon-released.sh', [join(work, 'bad.json')]).code).toBe(1)
  })
})

describe('is-listed.sh', () => {
  const found = JSON.stringify({
    results: [{ extensions: [{ versions: [{ version: '0.6.0' }, { version: '0.5.0' }] }] }],
  })
  const empty = JSON.stringify({ results: [{ extensions: [] }] })

  test('marketplace: passes when the gallery lists the version', () => {
    expect(run('is-listed.sh', ['marketplace', '0.6.0'], { STUB_GALLERY: found }).code).toBe(0)
  })

  test('marketplace: fails, after its tries, when the gallery does not list it', () => {
    const result = run('is-listed.sh', ['marketplace', '0.6.0'], { STUB_GALLERY: empty })
    expect(result.code).toBe(1)
    expect(result.log.trim().split('\n')).toHaveLength(3)
    expect(result.out).toContain('0.6.0')
  })

  test('marketplace: a version that is not exactly the one asked for does not count', () => {
    expect(run('is-listed.sh', ['marketplace', '0.6'], { STUB_GALLERY: found }).code).toBe(1)
  })

  test('openvsx: passes when the registry has the version', () => {
    const result = run('is-listed.sh', ['openvsx', '0.6.0'])
    expect(result.code).toBe(0)
    expect(result.log).toContain('https://open-vsx.org/api/localix/code/0.6.0')
  })

  test('openvsx: fails when it does not', () => {
    expect(run('is-listed.sh', ['openvsx', '0.6.0'], { STUB_OVSX: '22' }).code).toBe(1)
  })

  test('an unknown marketplace is an error, not a pass', () => {
    expect(run('is-listed.sh', ['elsewhere', '0.6.0']).code).toBe(2)
  })
})
