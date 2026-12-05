/**
 * The connection's settings: what the person types is checked once, kept, and read back only when
 * it still reads as complete settings.
 */
import { describe, expect, test } from 'bun:test'

import type { Shelf } from '../src/settings.ts'
import { parseSettings, readSettings, typedOf } from '../src/settings.ts'

function shelf(): Shelf & { readonly items: Map<string, string> } {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  }
}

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

describe('kept settings', () => {
  test('come back as they were kept', () => {
    const kept = shelf()
    const settings = { port: 7787, token: 'abc', folder: '/root/work' }
    kept.setItem('localix.mobile.daemon', JSON.stringify(settings))
    expect(readSettings(kept)).toEqual(settings)
    expect(typedOf(readSettings(kept))).toEqual({
      port: '7787',
      token: 'abc',
      folder: '/root/work',
    })
  })

  test('read as none when missing or damaged', () => {
    const kept = shelf()
    expect(readSettings(kept)).toBeNull()
    for (const raw of ['{', 'null', '{"port":"7787","token":"a","folder":"/"}', '{"port":1}']) {
      kept.items.set('localix.mobile.daemon', raw)
      expect(readSettings(kept)).toBeNull()
    }
  })

  test('the form starts from the defaults', () => {
    expect(typedOf(null)).toEqual({ port: '7787', token: '', folder: '/root' })
  })
})
