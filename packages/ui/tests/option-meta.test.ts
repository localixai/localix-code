/**
 * Option as Meta in a terminal, as Settings sets it: on a Mac, only the side chosen sends ESC and
 * the key (neither by default, as many layouts type @ [ ] { } with Option); off a Mac, Alt is
 * always Meta.
 */
import { expect, test } from 'bun:test'

import { optionIsMeta } from '../src/controls/terminal-keys.ts'
import { DEFAULTS } from '../src/lib/preferences.ts'

test('on a Mac, Option is Meta only on the side chosen, and on neither by default', () => {
  expect(DEFAULTS.optionMeta).toBe('off')
  expect(optionIsMeta(true, 'AltLeft', 'off', true)).toBe(false)
  expect(optionIsMeta(true, 'AltLeft', 'left', true)).toBe(true)
  expect(optionIsMeta(true, 'AltRight', 'left', true)).toBe(false)
  expect(optionIsMeta(true, 'AltRight', 'right', true)).toBe(true)
  expect(optionIsMeta(true, 'AltRight', 'both', true)).toBe(true)
})

test('with no Option held, or off a Mac, the setting does not matter', () => {
  expect(optionIsMeta(false, 'AltLeft', 'both', true)).toBe(false)
  expect(optionIsMeta(true, 'AltLeft', 'off', false)).toBe(true)
})
