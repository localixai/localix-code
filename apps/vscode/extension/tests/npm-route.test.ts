/**
 * localixd installed through npm and run through npx: how the found binary's real path says it
 * was installed, which runner starts the daemon (an installed binary over a download over npx
 * over nothing), and the login shell's `PATH` read from its output and added after the editor's.
 */
import { describe, expect, test } from 'bun:test'

import { chooseRunner, installKind } from '../src/daemon/install/install-kind.ts'
import { mergePaths, parseShellPath } from '../src/daemon/shell-path.ts'

describe('npm and npx', () => {
  test('tells ours, npm and other installs apart', () => {
    expect(installKind('/h/.localixd/bin/localixd-0.1.0', '/h')).toBe('ours')
    expect(installKind('/usr/local/lib/node_modules/localixd/bin/localixd.js', '/h')).toBe('npm')
    expect(
      installKind(
        '/h/.nvm/versions/node/v22/lib/node_modules/@localix-ai/localixd-darwin-arm64/bin/localixd',
        '/h',
      ),
    ).toBe('npm')
    expect(installKind('/opt/homebrew/bin/localixd', '/h')).toBe('other')
    expect(installKind('/x/node_modules/localixd-fork/bin/localixd', '/h')).toBe('other')
  })

  test('an installed binary wins; npx only when the download failed', () => {
    const table = [
      [true, true, true, 'installed'],
      [true, false, true, 'installed'],
      [false, true, true, 'download'],
      [false, false, true, 'npx'],
      [false, false, false, 'missing'],
    ] as const
    for (const [found, downloaded, npx, runner] of table) {
      expect(chooseRunner({ found, downloaded, npx, published: true })).toBe(runner)
    }
  })

  // npm's platform packages are built from the same release: where the release has no build for
  // this system, npx would only fetch a package that cannot start, so nothing is run.
  test('a system the release has no build for is unsupported, npx or not', () => {
    expect(chooseRunner({ found: false, downloaded: false, npx: true, published: false })).toBe(
      'unsupported',
    )
    expect(chooseRunner({ found: false, downloaded: false, npx: false, published: false })).toBe(
      'unsupported',
    )
    expect(chooseRunner({ found: true, downloaded: false, npx: true, published: false })).toBe(
      'installed',
    )
  })

  test("reads the login shell's PATH and adds what the editor lacks", () => {
    expect(parseShellPath('Welcome!\n/usr/bin:/h/.nvm/bin')).toBe('/usr/bin:/h/.nvm/bin')
    expect(parseShellPath('')).toBeNull()
    expect(parseShellPath('no path here')).toBeNull()
    expect(mergePaths('/usr/bin:/bin', '/h/.volta/bin:/usr/bin', ':')).toBe(
      '/usr/bin:/bin:/h/.volta/bin',
    )
    expect(mergePaths('/usr/bin', null, ':')).toBe('/usr/bin')
  })
})
