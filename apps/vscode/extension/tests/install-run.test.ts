/**
 * The install over fake ports: the happy path places the build, and every refusal (a version that
 * is not one, a bad signature, no build for this system, a hash that differs, an executable that
 * does not print its version) raises an `InstallError` with nothing placed; no build for this
 * system is a `NoBuild` that names the systems the release has.
 */
import { describe, expect, test } from 'bun:test'

import type { InstallPorts } from '../src/daemon/install/run-install.ts'
import { InstallError, NoBuild, Refused, runInstall } from '../src/daemon/install/run-install.ts'

const BASE = 'https://dl.localix.ai/localixd'
const BUILD = 'localixd-0.3.0-linux-x64.gz'
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

interface Fake {
  readonly ports: InstallPorts
  readonly placed: string[]
}

function fake(change: Partial<InstallPorts> = {}): Fake {
  const placed: string[] = []
  const files: Readonly<Record<string, string>> = {
    [`${BASE}/0.3.0/SHA256SUMS`]: `hash-of-build  ${BUILD}\n`,
    [`${BASE}/0.3.0/SHA256SUMS.sig`]: 'sig',
    [`${BASE}/0.3.0/${BUILD}`]: 'build',
  }
  const ports: InstallPorts = {
    system: () => Promise.resolve('linux-x64'),
    fetch: (url) => Promise.resolve(bytes(files[url] ?? '')),
    verify: () => Promise.resolve(true),
    sha256: (data) => (new TextDecoder().decode(data) === 'build' ? 'hash-of-build' : 'other'),
    gunzip: (data) => Promise.resolve(data),
    stage: () => Promise.resolve('/w/localixd'),
    runVersion: () => Promise.resolve('0.3.0\n'),
    place: (staged, version) => {
      placed.push(`${staged}@${version}`)
      return Promise.resolve('/h/.local/bin/localixd')
    },
    browsers: () => Promise.resolve(),
    progress: () => undefined,
    ...change,
  }
  return { ports, placed }
}

async function refused(
  change: Partial<InstallPorts>,
  wanted = '0.3.0',
  kind: typeof InstallError = InstallError,
): Promise<void> {
  const { ports, placed } = fake(change)
  const error: unknown = await runInstall(ports, wanted).then(
    () => null,
    (thrown: unknown) => thrown,
  )
  expect(error).toBeInstanceOf(kind)
  expect(placed).toEqual([])
}

describe('an install', () => {
  test('places the checked build', async () => {
    const { ports, placed } = fake()
    expect(await runInstall(ports, '0.3.0')).toEqual({
      version: '0.3.0',
      path: '/h/.local/bin/localixd',
      browsers: null,
    })
    expect(placed).toEqual(['/w/localixd@0.3.0'])
  })

  // The notification's bar: each step says how far it is, never back, and the download's own
  // body fills the stretch up to the check.
  test('says how far it is, forward only and within 0 to 100, the download by its bytes', async () => {
    const shares: number[] = []
    const { ports: whole } = fake()
    const ports: InstallPorts = {
      ...whole,
      progress: (_text, share) => void shares.push(share),
      fetch: (url, max, onFraction) => {
        if (url.endsWith(BUILD)) onFraction?.(0.5)
        return whole.fetch(url, max)
      },
    }
    await runInstall(ports, '0.3.0')
    expect(shares.length).toBeGreaterThan(4)
    expect(shares.toSorted((a, b) => a - b)).toEqual(shares)
    expect(shares.every((share) => share >= 0 && share <= 100)).toBe(true)
    expect(shares).toContain(50) // 15 + 0.5 * (85 - 15)
  })

  // As localixd's install.sh ends: the placed program lets the Chromium browsers start it, so
  // Localix Code for Chrome finds the daemon a client installed.
  test('lets the browsers start the placed program, once, after it is placed', async () => {
    const order: string[] = []
    const { ports } = fake({
      place: () => {
        order.push('place')
        return Promise.resolve('/h/.local/bin/localixd')
      },
      browsers: (path) => {
        order.push(`browsers ${path}`)
        return Promise.resolve()
      },
    })
    await runInstall(ports, '0.3.0')
    expect(order).toEqual(['place', 'browsers /h/.local/bin/localixd'])
  })

  // A released localixd older than the `browsers` command does not know it: the install stands,
  // and why the browsers cannot start it is handed back for the log.
  test('a failed browsers step leaves the install standing and says why', async () => {
    const { ports, placed } = fake({
      browsers: () => Promise.reject(new Error('localixd browsers exited with 2')),
    })
    expect(await runInstall(ports, '0.3.0')).toEqual({
      version: '0.3.0',
      path: '/h/.local/bin/localixd',
      browsers: 'localixd browsers exited with 2',
    })
    expect(placed).toEqual(['/w/localixd@0.3.0'])
  })

  test('refuses a bad signature, so that nothing is run in its place', () =>
    refused({ verify: () => Promise.resolve(false) }, '0.3.0', Refused))

  test('refuses a system without a build', () =>
    refused({ system: () => Promise.resolve('linux-arm64') }))

  test('says which systems the release has builds for when this one has none', async () => {
    const { ports, placed } = fake({ system: () => Promise.resolve('win32-arm64') })
    const error: unknown = await runInstall(ports, '0.3.0').then(
      () => null,
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(NoBuild)
    expect(error).toMatchObject({ system: 'win32-arm64', systems: ['linux-x64'] })
    expect(placed).toEqual([])
  })

  test('refuses a build whose hash differs, so that nothing is run in its place', () =>
    refused({ sha256: () => 'tampered' }, '0.3.0', Refused))

  test('refuses an executable that does not print its version', () =>
    refused({ runVersion: () => Promise.resolve('0.2.9') }))

  test('refuses a version that is not one', async () => {
    for (const wanted of ['0.3', '../../etc']) await refused({}, wanted)
  })
})
