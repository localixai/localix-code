/** What the shelf says at rest: what matters most, how many there are of it, and how long the one at work has been at it. */
import { expect, test } from 'bun:test'

import { shortSpan } from '../src/lib/time.ts'
import { digestOf } from '../src/shelf/shelf-digest.tsx'
import type { ShelfItem, Standing } from '../src/shelf/shelf-item.ts'

const item = (is: Standing, since?: number): ShelfItem => ({
  id: `${is}${since}`,
  name: is,
  is,
  says: '',
  led: { of: undefined, svg: null },
  ...(since === undefined ? {} : { since }),
})

test('who waits comes before what is done, and that before what goes on', () => {
  const all = [item('works', 5), item('said'), item('asks'), item('asks', 2), item('rests')]
  expect(digestOf(all)).toEqual({ is: 'asks', count: 2, works: true, since: null })
  expect(digestOf(all.slice(0, 2))).toEqual({ is: 'said', count: 1, works: true, since: null })
  expect(digestOf([item('said')])?.works).toBe(false)
})

test('one at work says since when, more of them how many', () => {
  expect(digestOf([item('works', 5)])).toEqual({ is: 'works', count: 1, works: true, since: 5 })
  expect(digestOf([item('works', 5), item('works', 9)])).toMatchObject({ count: 2, since: null })
})

test('with nothing going on it says nothing', () => {
  expect([digestOf([]), digestOf([item('rests')])]).toEqual([null, null])
})

test('a span is one short word', () => {
  const minute = 60_000
  expect([0, 5, 59, 60, 125, 60 * 24, 60 * 50].map((each) => shortSpan(each * minute))).toEqual([
    '1m',
    '5m',
    '59m',
    '1h',
    '2h',
    '1d',
    '2d',
  ])
})
