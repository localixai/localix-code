/**
 * Every plugin command the phone's haptics play is allowed in the window's capability: the
 * plugin's `default` set allows none, and a refused command fails where no one sees it.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { COMMANDS } from '../src/haptics.ts'

const capability = JSON.parse(
  readFileSync(new URL('../src-tauri/capabilities/default.json', import.meta.url), 'utf8'),
) as { permissions: readonly (string | { identifier: string })[] }

const allowed = new Set(
  capability.permissions.map((each) => (typeof each === 'string' ? each : each.identifier)),
)

describe('haptics capability', () => {
  test.each([...COMMANDS])('allows %s', (command) => {
    expect(allowed.has(`haptics:allow-${command.replaceAll('_', '-')}`)).toBe(true)
  })
})
