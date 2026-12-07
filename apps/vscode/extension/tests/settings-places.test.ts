/**
 * The places the extension opens the editor's Settings at name settings the manifest has: a
 * place that names one no longer there would open on nothing.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { DAEMON_SETTINGS, settingsQuery } from '../src/commands/settings-places.ts'

const manifest = JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')) as {
  contributes: { configuration: { properties: Record<string, unknown> } }
}

test("the daemon's settings are settings the manifest contributes", () => {
  const contributed = Object.keys(manifest.contributes.configuration.properties)
  for (const id of DAEMON_SETTINGS) expect(contributed).toContain(id)
})

test('a place is opened by its settings ids alone', () => {
  expect(settingsQuery(DAEMON_SETTINGS)).toBe('@id:localix.daemonPath,localix.autoInstall')
})
