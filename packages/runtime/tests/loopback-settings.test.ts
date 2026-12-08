/**
 * A page host's settings for localixd: what the person types is checked once, each field saying
 * what is wrong with it, and what was kept reads back only while it is still complete.
 */
import { describe, expect, test } from 'bun:test'

import { keptSettings, parseSettings } from '../src/loopback/settings.ts'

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
      expect(parseSettings({ ...typed, port }).ok).toBe(false)
    }
    expect(parseSettings({ ...typed, token: '' }).ok).toBe(false)
    expect(parseSettings({ ...typed, token: 'a b' }).ok).toBe(false)
    expect(parseSettings({ ...typed, folder: 'root' }).ok).toBe(false)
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
