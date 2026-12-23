/**
 * A panel's address names its tab, and reading it back gives the same tab; an address that names
 * none, or names something that is not a tab's id, gives none.
 */
import { describe, expect, test } from 'bun:test'
import * as fc from 'fast-check'

import { panelPath, tabOf } from '../src/panel-path.ts'

const searchOf = (path: string): string => path.slice(path.indexOf('?'))

describe('panelPath and tabOf', () => {
  test('a tab written into the address reads back as itself', () => {
    fc.assert(
      fc.property(fc.nat({ max: Number.MAX_SAFE_INTEGER }), (tab) => {
        expect(tabOf(searchOf(panelPath(tab)))).toBe(tab)
      }),
    )
  })

  test('an address with no tab, or not a tab id, names none', () => {
    for (const search of [
      '',
      '?',
      '?tab=',
      '?tab=-1',
      '?tab=1.5',
      '?tab=x',
      '?tab=99999999999999999999',
    ])
      expect(tabOf(search)).toBeNull()
  })
})
