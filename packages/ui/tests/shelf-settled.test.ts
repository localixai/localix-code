/** The marks of the open shelf keep their places, whatever the sessions come to, so that nothing goes from under the hand. */
import { expect, test } from 'bun:test'

import type { ShelfItem, Standing } from '../src/shelf/shelf-item.ts'
import { MOST } from '../src/shelf/shelf-item.ts'
import { markAt, PITCH } from '../src/shelf/shelf-room.ts'
import { settle } from '../src/shelf/shelf-settled.ts'

const item = (id: string, is: Standing = 'works'): ShelfItem => ({
  id,
  name: id,
  is,
  says: '',
  led: { of: undefined, svg: null },
})
const said = ({ shown }: ReturnType<typeof settle>) => shown.map(({ id, is }) => `${id} ${is}`)
const along = (index: number, count: number, came: number) =>
  markAt(1, index, { count, specks: 1, middle: 400 - (came * PITCH) / 2 }).along
const begun = { shown: [item('a'), item('b'), item('c')], came: 0 }

test('one that comes first in the list, and one that has nothing more to say, keep their places', () => {
  const at = settle(begun, [item('c', 'asks'), item('a')])
  expect(said(at)).toEqual(['a works', 'b rests', 'c asks'])
  expect(at.came).toBe(0)
})

test('one that comes meanwhile stands before the others, and none of them moves', () => {
  const at = settle(begun, [item('a'), item('new', 'asks'), item('b'), item('c')])
  expect(said(at)).toEqual(['new asks', 'a works', 'b works', 'c works'])
  expect([0, 1, 2].map((index) => along(index + 1, 5, at.came))).toEqual(
    [0, 1, 2].map((index) => along(index, 4, 0)),
  )
})

test('with no room left one that comes waits until the shelf is opened again', () => {
  const full = Array.from({ length: MOST }, (_, index) => item(`s${index}`))
  const at = settle({ shown: full, came: 0 }, [item('new', 'asks'), ...full])
  expect([at.shown.length, at.came, at.shown[0]?.id]).toEqual([MOST, 0, 's0'])
})
