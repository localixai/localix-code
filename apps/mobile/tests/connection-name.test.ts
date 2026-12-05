/** A connection's name: a server of this phone's own, as it is now; any other, as saved. */
import { expect, test } from 'bun:test'

import { nameOf } from '../src/connection-name.ts'
import type { Connection } from '../src/connections.ts'

const saved = (local?: string): Connection => ({
  id: 'c1',
  name: 'Saved name',
  port: 0,
  token: '',
  folder: '/root',
  ...(local === undefined ? {} : { local }),
})

test('a server of this phone reads its name as it is now, renamed or not', () => {
  expect(nameOf(saved('a7'), [{ id: 'a7', name: 'Fold' }])).toBe('Fold')
})

test('another server, or one of this phone gone, keeps the name it was saved with', () => {
  expect(nameOf(saved(), [{ id: 'a7', name: 'Fold' }])).toBe('Saved name')
  expect(nameOf(saved('zz'), [{ id: 'a7', name: 'Fold' }])).toBe('Saved name')
})
