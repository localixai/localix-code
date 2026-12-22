/**
 * What follows an install that did not happen, with no localixd on the machine and an `npx` there:
 * a release that was not the release key's, or an install the person cancelled, runs nothing and
 * is shown; a release that could not be had or checked (no `ssh-keygen`), or an editor that runs as
 * root, runs it through npx; a release with no build for this system runs nothing, and neither does
 * an install that failed while a localixd came to be there.
 * What npm is asked for, by npx or by an update, is never older than the daemon this extension
 * is built for, whatever dl.localix.ai says is the latest.
 */
import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { DAEMON_VERSION } from '@localix-ai/localixd-sdk'

import type { UpdateDeps } from '../src/daemon/install/daemon-updates.ts'
import type { InstallerDeps } from '../src/daemon/install/installer.ts'
import { machine, person, release } from './support/release-host.ts'
import { standInVscode } from './support/vscode.ts'

standInVscode({})
const { DaemonUpdates } = await import('../src/daemon/install/daemon-updates.ts')
const { DaemonInstaller } = await import('../src/daemon/install/installer.ts')

let host: ReturnType<typeof machine>
beforeAll(() => {
  host = machine()
})
afterAll(() => host.restore())
beforeEach(() => {
  person.uid = 501
})

const VERSION = '99.0.0'

/** A release whose sums are signed by nobody. */
const files: Readonly<Record<string, string>> = {
  '/latest': VERSION,
  [`/${VERSION}/SHA256SUMS`]: `${'0'.repeat(64)}  localixd-${VERSION}-darwin-arm64.gz\n`,
  [`/${VERSION}/SHA256SUMS.sig`]: 'not a signature',
}
const served = (path: string): Response =>
  files[path] === undefined ? new Response('', { status: 404 }) : new Response(files[path])

/** Does `work` once `signal` is aborted, at once when it was. */
function whenAborted(signal: AbortSignal | null, work: () => void): void {
  if (signal?.aborted === true) work()
  else signal?.addEventListener('abort', work)
}

/** One install from a missing daemon to its end: what was run, retried and shown. */
async function installed({ cancelled = false, foundAfter = false } = {}) {
  const said: string[] = []
  let ran: readonly string[] | null = null
  let located = 0
  const { promise: end, resolve: ended } = Promise.withResolvers<void>()
  const token = {
    onCancellationRequested: (cancel: () => void) => {
      if (cancelled) setTimeout(cancel, 0)
      return { dispose: () => undefined }
    },
  }
  const deps = {
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
    center: {
      work: (_event: unknown, task: (report: () => void, token: unknown) => Promise<unknown>) =>
        task(() => undefined, token),
      show: async (event: { readonly id: string; readonly detail: string | null }) => {
        said.push(`${event.id}: ${event.detail ?? ''}`)
        return null
      },
    },
    autoInstall: () => true,
    retry: () => {
      said.push('retry')
      ended()
    },
    missing: () => {
      said.push('missing')
      ended()
    },
    unsupported: (system: string, systems: readonly string[]) => {
      said.push(`unsupported: ${system} of ${systems.join(', ')}`)
      ended()
    },
    // Asked before the install, and again once it failed.
    locate: async () => {
      located += 1
      return foundAfter && located > 1
        ? { found: true, path: '/usr/local/bin/localixd' }
        : { found: false, searched: [] }
    },
    setup: () => undefined,
    useFallback: (fallback: { readonly args: readonly string[] } | null) => {
      ran = fallback?.args ?? null
    },
    newest: () => undefined,
  }
  new DaemonInstaller(deps as unknown as InstallerDeps).onMissing([])
  await end
  await Bun.sleep(0)
  return { ran: ran as readonly string[] | null, said }
}

describe('an install that ended in a refusal', () => {
  test('runs nothing when the signature is not the release key’s, and says so', async () => {
    release.answer = served
    expect(await installed()).toEqual({
      ran: null,
      said: [
        'missing',
        "localixd-install: the release's signature is not the release key's: nothing was installed",
      ],
    })
  })

  test('runs nothing when the person cancelled it', async () => {
    release.answer = (path, signal) =>
      path === '/latest'
        ? served(path)
        : new Promise((_, refuse) => whenAborted(signal, () => refuse(new Error('aborted'))))
    expect(await installed({ cancelled: true })).toEqual({
      ran: null,
      said: ['missing', 'localixd-install: cancelled: nothing was installed'],
    })
  })

  test('runs nothing when the person cancelled it as a file came', async () => {
    release.answer = (path, signal) =>
      path === '/latest'
        ? served(path)
        : new Response(
            new ReadableStream({
              start: (body) => whenAborted(signal, () => body.error(new Error('aborted'))),
            }),
          )
    expect((await installed({ cancelled: true })).ran).toBeNull()
  })
})

describe('an install with no release to judge', () => {
  const NPX = ['--yes', `localixd@${VERSION}`]

  test('runs localixd through npx when a file does not come', async () => {
    release.answer = (path) => {
      if (path === '/latest') return served(path)
      throw new Error('no network')
    }
    const { ran, said } = await installed()
    expect(ran).toEqual(NPX)
    expect(said).toEqual(['retry', 'localixd-npx: '])
  })

  test('runs it so where there is no ssh-keygen to check the release', async () => {
    const path = process.env['PATH']
    process.env['PATH'] = host.dir
    release.answer = served
    try {
      expect((await installed()).ran).toEqual(NPX)
    } finally {
      process.env['PATH'] = path
    }
  })

  test('runs it so in an editor that runs as root', async () => {
    person.uid = 0
    release.answer = served
    expect((await installed()).ran).toEqual(NPX)
  })

  test('runs nothing in place of a localixd that is there by then, and says why it failed', async () => {
    person.uid = 0
    release.answer = served
    expect(await installed({ foundAfter: true })).toEqual({
      ran: null,
      said: [
        'missing',
        'localixd-install: the editor runs as root: localixd installs for a person, not root',
      ],
    })
  })
})

/** Checks no signature: a stand-in that takes any. */
const keygen = (): string => join(host.dir, 'ssh-keygen')

/** A release for another system alone. */
const elsewhere = (path: string): Response =>
  path === `/${VERSION}/SHA256SUMS`
    ? new Response(`${'0'.repeat(64)}  localixd-${VERSION}-aix-ppc64.gz\n`)
    : served(path)

describe('a release with no build for this system', () => {
  beforeAll(() => {
    writeFileSync(keygen(), '#!/bin/sh\nexit 0\n')
    chmodSync(keygen(), 0o755)
  })
  afterAll(() => rmSync(keygen()))

  test('says so once and runs nothing, npx or not', async () => {
    release.answer = elsewhere
    expect(await installed()).toEqual({
      ran: null,
      said: [`unsupported: ${process.platform}-${process.arch} of aix-ppc64`],
    })
  })

  test('is a failed install where a localixd is there by then', async () => {
    release.answer = elsewhere
    const { ran, said } = await installed({ foundAfter: true })
    expect(ran).toBeNull()
    expect(said[0]).toBe('missing')
    expect(said[1]).toContain('has no build for')
  })
})

/** dl.localix.ai with no release, whose latest is `latest`; null: it cannot be reached. */
const says = (latest: string | null) => (path: string) => {
  if (latest === null) throw new Error('no network')
  return path === '/latest' ? new Response(latest) : new Response('', { status: 503 })
}

describe('the localixd npm is asked for', () => {
  const FLOOR = `localixd@${DAEMON_VERSION}`

  test('through npx is the latest, never older than this extension needs', async () => {
    for (const [latest, wanted] of [
      [null, FLOOR],
      ['0.1.0', FLOOR],
      ['<html>', FLOOR],
      [VERSION, `localixd@${VERSION}`],
    ] as const) {
      release.answer = says(latest)
      expect((await installed()).ran).toEqual(['--yes', wanted])
    }
  })

  test('by an update of one that speaks an older protocol is too', async () => {
    for (const [latest, wanted] of [
      [null, FLOOR],
      ['0.1.0', FLOOR],
      [VERSION, `localixd@${VERSION}`],
    ] as const) {
      release.answer = says(latest)
      expect(await updatedByNpm()).toBe(`install -g ${wanted}`)
    }
  })
})

/** How npm was run to update the localixd beside it. */
async function updatedByNpm(): Promise<string> {
  const { promise: end, resolve: ended } = Promise.withResolvers<void>()
  const silent = { info: () => undefined, warn: () => ended(), error: () => ended() }
  const deps = {
    log: silent,
    center: {
      work: (_event: unknown, task: () => Promise<unknown>) => task().finally(ended),
      show: async () => null,
    },
    restart: async () => undefined,
  }
  const updates = new DaemonUpdates(deps as unknown as UpdateDeps)
  updates.npmForProtocol(join(host.dir, 'localixd'))
  await end
  updates.dispose()
  const ran = join(host.dir, 'npm-ran')
  try {
    return readFileSync(ran, 'utf8').trim()
  } catch {
    return 'npm was not run'
  } finally {
    rmSync(ran, { force: true })
  }
}
