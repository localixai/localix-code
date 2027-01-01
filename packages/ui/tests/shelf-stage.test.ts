/** The shelf at the screen's edge by the pointer: it opens to one that rests, folds after a moment away, and is not wanted back just after. */
import { expect, test } from 'bun:test'

import { MOST, onShelf } from '../src/shelf/shelf-item.ts'
import type { ShelfItem, Standing } from '../src/shelf/shelf-item.ts'
import { ShelfStage } from '../src/shelf/shelf-stage.ts'

/** A clock the test moves, and the stages it came to. */
function shelf() {
  let now = 0
  const due = new Set<{ at: number; run: () => void }>()
  const seen: string[] = []
  const by = new ShelfStage(
    (stage) => seen.push(stage),
    (run, ms) => {
      const one = { at: now + ms, run }
      due.add(one)
      return () => void due.delete(one)
    },
  )
  const passes = (ms: number) => {
    now += ms
    for (const one of due) if (one.at <= now && due.delete(one)) one.run()
  }
  return { by, seen, passes }
}

test('one that only goes past opens nothing', () => {
  const { by, seen, passes } = shelf()
  by.comes()
  passes(80)
  by.leaves()
  passes(1000)
  expect(seen).toEqual([])
})

test('one that rests sees the marks, and staying on one, the names; a moment away keeps it', () => {
  const { by, seen, passes } = shelf()
  by.comes()
  by.stays()
  passes(150)
  expect(seen).toEqual(['marks'])
  by.stays()
  passes(300)
  expect(seen).toEqual(['marks', 'lines'])
  by.leaves()
  passes(200)
  by.comes()
  passes(1000)
  expect(seen).toEqual(['marks', 'lines'])
  by.leaves()
  passes(500)
  expect(seen.at(-1)).toBe('rest')
})

test('folded by a press it does not open again under the same hand, and does a little later', () => {
  const { by, seen, passes } = shelf()
  by.opens()
  by.folds()
  by.comes()
  passes(300)
  expect(seen).toEqual(['lines', 'rest'])
  passes(400)
  by.comes()
  passes(150)
  expect(seen.at(-1)).toBe('marks')
})

const item = (id: string, is: Standing): ShelfItem => ({
  id,
  name: id,
  is,
  says: '',
  led: { of: undefined, svg: null, picture: null },
})

test('with too many for it those that wait for the person stay, each in its place', () => {
  const rests = Array.from({ length: MOST }, (_, at) => item(`r${at}`, 'rests'))
  const shown = onShelf([...rests, item('works', 'works'), item('asks', 'asks')])
  expect(shown).toHaveLength(MOST)
  expect(shown.slice(-2).map(({ id }) => id)).toEqual(['works', 'asks'])
})
