/**
 * The daemon version the SDK says is the one it was generated from: its own package's version,
 * which `bun run gen` keeps equal to the daemon's (D3).
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { DAEMON_VERSION } from '../src/index.js'

test('the SDK names the daemon of its own version', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  expect(DAEMON_VERSION).toBe(manifest.version)
  expect(DAEMON_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
})
