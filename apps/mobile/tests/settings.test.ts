/**
 * The connection's settings: what the person types is checked once, kept, and read back only when
 * it still reads as complete settings.
 */
import { describe, expect, test } from 'bun:test'

import type { Shelf } from '../src/settings.ts'
import { readSettings, typedOf } from '../src/settings.ts'

function shelf(): Shelf & { readonly items: Map<string, string> } {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  }
}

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
