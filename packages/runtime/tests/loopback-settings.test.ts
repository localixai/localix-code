/**
 * A page host's settings for localixd: what the person types is checked once, each field saying
 * what is wrong with it, and what was kept reads back only while it is still complete.
 */
import { describe, expect, test } from 'bun:test'

import { keptSettings, parseSettings } from '../src/loopback/settings.ts'

/** The field a check found wrong; null when it parsed. */
const fieldOf = (parsed: ReturnType<typeof parseSettings>) => (parsed.ok ? null : parsed.field)

describe('parseSettings', () => {
  test('takes a port, a token and a full path, trimmed', () => {
    expect(parseSettings({ port: ' 7787 ', token: ' abc ', folder: ' /root ' })).toEqual({
      ok: true,
      settings: { port: 7787, token: 'abc', folder: '/root' },
    })
  })

  test('says what is wrong with each field', () => {
    const typed = { port: '7787', token: 'abc', folder: '/root' }
    for (const port of ['', '0', '65536', '77.5', 'x']) {
      expect(fieldOf(parseSettings({ ...typed, port }))).toBe('port')
    }
    expect(fieldOf(parseSettings({ ...typed, token: '' }))).toBe('token')
    expect(fieldOf(parseSettings({ ...typed, token: 'a b' }))).toBe('token')
    expect(fieldOf(parseSettings({ ...typed, folder: 'root' }))).toBe('folder')
  })
})

describe('keptSettings', () => {
  test('reads back complete settings and nothing else', () => {
    expect(keptSettings({ port: 7787, token: 'abc', folder: '/root' })).toEqual({
      port: 7787,
      token: 'abc',
      folder: '/root',
    })
    expect(keptSettings({ port: '7787', token: 'abc', folder: '/root' })).toBeNull()
    expect(keptSettings(null)).toBeNull()
  })
})
