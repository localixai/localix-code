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
    () => seen.push('chat'),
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

test('one that stays on a mark has its chat at once, and on another one that one’s', () => {
  const { by, seen, passes } = shelf()
  by.comes()
  passes(90)
  by.stays()
  passes(130)
  expect(seen).toEqual(['marks', 'card', 'chat'])
  // The hand goes past a mark on its way to the next.
  by.stays()
  passes(60)
  by.stays()
  passes(130)
  expect(seen).toEqual(['marks', 'card', 'chat', 'chat'])
})

test('one that only goes past opens nothing', () => {
  const { by, seen, passes } = shelf()
  by.comes()
  passes(60)
  by.leaves()
  passes(1000)
  expect(seen).toEqual([])
})

test('one that rests sees the marks, and staying on one, its chat; a moment away keeps it', () => {
  const { by, seen, passes } = shelf()
  by.comes()
  by.stays()
  passes(150)
  expect(seen).toEqual(['marks'])
  by.stays()
  passes(300)
  expect(seen).toEqual(['marks', 'card', 'chat'])
  by.leaves()
  passes(200)
  by.comes()
  passes(1000)
  expect(seen).toEqual(['marks', 'card', 'chat'])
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
  expect(seen).toEqual(['card', 'rest'])
  passes(400)
  by.comes()
  passes(150)
  expect(seen.at(-1)).toBe('marks')
})

test('the hand that comes back to it just after opens it still, a moment later', () => {
  const { by, seen, passes } = shelf()
  by.opens()
  by.folds()
  passes(100)
  by.comes()
  passes(300)
  expect(seen).toEqual(['card', 'rest'])
  passes(400)
  expect(seen).toEqual(['card', 'rest', 'marks'])
})

test('keys that come to it as it is put away are not meant for it', () => {
  const { by, seen, passes } = shelf()
  by.opens()
  by.folds()
  by.focused()
  expect(seen).toEqual(['card', 'rest'])
  passes(700)
  by.focused()
  expect(seen).toEqual(['card', 'rest', 'card'])
})

test('with news it looks out by itself and goes back, unless the pointer comes to it meanwhile', () => {
  const { by, seen, passes } = shelf()
  by.peeks()
  expect(seen).toEqual(['card'])
  passes(5100)
  expect(seen).toEqual(['card', 'rest'])
  by.peeks()
  passes(3000)
  by.comes()
  passes(6000)
  expect(seen.at(-1)).toBe('card')
  by.leaves()
  passes(500)
  expect(seen.at(-1)).toBe('rest')
})

test('a question looks out for longer than what is only said', () => {
  const { by, seen, passes } = shelf()
  by.peeks('asks')
  passes(13_000)
  expect(seen).toEqual(['card'])
  passes(1100)
  expect(seen).toEqual(['card', 'rest'])
})

test('what comes while a hand is at it, or has just gone, changes nothing of what is open', () => {
  const { by, seen, passes } = shelf()
  by.opens()
  by.comes()
  expect(by.peeks()).toBe(false)
  passes(6000)
  // The hand still rests on the chat.
  expect(seen).toEqual(['card'])
  by.leaves()
  passes(200)
  expect(by.peeks('asks')).toBe(false)
  passes(300)
  expect(seen).toEqual(['card', 'rest'])
})

test('another thing that comes takes the place of the one that looks out', () => {
  const { by, seen, passes } = shelf()
  expect([by.peeks(), by.peeks('asks')]).toEqual([true, true])
  passes(13_000)
  expect(seen).toEqual(['card'])
})

const item = (id: string, is: Standing): ShelfItem => ({
  id,
  name: id,
  is,
  says: '',
  led: { of: undefined, svg: null },
})

test('with too many for it those that wait for the person stay, each in its place', () => {
  const rests = Array.from({ length: MOST }, (_, at) => item(`r${at}`, 'rests'))
  const shown = onShelf([...rests, item('works', 'works'), item('asks', 'asks')])
  expect(shown).toHaveLength(MOST)
  expect(shown.slice(-2).map(({ id }) => id)).toEqual(['works', 'asks'])
})
