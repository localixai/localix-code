/**
 * What the chat showed and a tab names by an id (a turn's changes, a picture) is kept for the
 * visit, only the newest: one looked at again counts as new, and the oldest goes first.
 */
import { expect, test } from 'bun:test'

import { compareOf, keepCompare } from '../src/workspace/compares.ts'
import { imageOf, keepImage } from '../src/workspace/images.ts'

const picture = (name: string) => ({ mime: 'image/png', data: name.repeat(70), name })
const files = (path: string) => [{ path, hunks: [] }] as never
const range = (count: number, of: string) => Array.from({ length: count }, (_, at) => `${of}${at}`)

test('ten turns’ changes are kept, the one not looked at longest going first', () => {
  const ids = range(10, 'c').map((name) => keepCompare(files(name)))
  const [first = '', second = ''] = ids
  expect(compareOf(first)?.[0]?.path).toBe('c0')
  keepCompare(files('new'))
  expect(compareOf(second)).toBeNull()
  expect(compareOf(first)?.[0]?.path).toBe('c0')
  expect(compareOf('of another visit')).toBeNull()
})

test('twelve pictures are kept, and one looked at stays the same picture for the next tab', () => {
  const [first = '', second = '', third = ''] = range(12, 'p').map((name) =>
    keepImage(picture(name)),
  )
  expect(imageOf(first)?.name).toBe('p0')
  expect(keepImage(picture('p1'))).toBe(second)
  keepImage(picture('new'))
  // The third was the one left alone longest: gone by its id and by what it holds.
  expect(imageOf(third)).toBeNull()
  expect(keepImage(picture('p2'))).not.toBe(third)
  expect(keepImage(picture('p0'))).toBe(first)
  expect(keepImage(picture('p1'))).toBe(second)
  expect(imageOf(first)?.name).toBe('p0')
})
