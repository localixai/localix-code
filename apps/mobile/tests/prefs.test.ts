/**
 * The phone's settings as kept: each missing or unknown value at its default, never a throw;
 * the system's colour mode followed when the person chose it.
 */
import { describe, expect, test } from 'bun:test'

import { DEFAULT_PREFS, parsePrefs, shownTheme } from '../src/prefs.ts'

describe('parsePrefs', () => {
  test('nothing kept, or text that is no settings, is the defaults', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS)
    expect(parsePrefs('[1]')).toEqual(DEFAULT_PREFS)
  })

  test('known values are kept, unknown ones fall back one by one', () => {
    expect(parsePrefs('{"theme":"light","text":"huge","font":"inter","haptics":false}')).toEqual({
      theme: 'light',
      text: 'default',
      font: 'inter',
      haptics: false,
    })
  })
})

describe('shownTheme', () => {
  test('light and dark are themselves; system follows the system', () => {
    expect(shownTheme('light', true)).toBe('light')
    expect(shownTheme('dark', false)).toBe('dark')
    expect(shownTheme('system', true)).toBe('dark')
    expect(shownTheme('system', false)).toBe('light')
  })
})
