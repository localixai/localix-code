/**
 * Every plugin command the phone's haptics play is allowed in the window's capability: the
 * plugin's `default` set allows none, and a refused command fails where no one sees it.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { COMMANDS, TOUCHES } from '../src/haptics.ts'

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

const kotlin = (name: string) =>
  readFileSync(
    new URL(`../src-tauri/gen/android/app/src/main/java/ai/localix/code/${name}`, import.meta.url),
    'utf8',
  )

describe("Android's own feedback", () => {
  const played = new Set([...kotlin('Haptics.kt').matchAll(/"([a-z]+)"/g)].map((hit) => hit[1]))

  test.each([...TOUCHES])('the window plays %s', (touch) => {
    expect(played.has(touch)).toBe(true)
  })

  test('the window takes a touch from the page, and plays no waveform of its own', () => {
    expect(kotlin('MainActivity.kt')).toContain('fun feel(touch: String)')
    expect(kotlin('Haptics.kt')).not.toMatch(/VibrationEffect|vibrate\(/)
  })
})
