/**
 * The window comes and goes by itself: with an answer, and under the pointer that rests on the folded one;
 * and it never takes the keys of who types, nor comes once it is put away.
 */
import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { MAIL, opened } from './support/spot.ts'
import { begun, named, turn } from './support/spot-begun.ts'

afterEach(() => void setSystemTime())

const run = (due: (() => void)[]) => {
  for (const each of due.splice(0)) each()
}

test('an answer that comes while it is folded unfolds it, with no keys taken', async () => {
  const { tell, tells, talk, asks, due, called, now } = begun()
  await asks(MAIL, 1, 's1', false)
  due.length = 0
  tells('s1', turn('idle'))
  expect(talk.state().news).toBe(true)
  expect(called.at(-1)).toBe('open s1 unasked')
  tell(opened(named('Slack'), 2, 's1', false))
  expect([talk.state().by, now()]).toEqual(['answer', 's1'])
  // They were at something in the app as it came.
  tell({ kind: 'touched', opening: 2 })
  expect(talk.state().stage).toBe('open')
  setSystemTime(Date.now() + 10_000)
  run(due)
  expect(talk.state().news).toBe(false)
})

test('put away, it stays away as an answer comes', async () => {
  const { tells, talk, asks, called } = begun()
  await asks(MAIL, 1, 's1', false)
  talk.hide()
  tells('s1', turn('idle'))
  expect(called.at(-1)).toBe('leave')
})

test('the pointer that rests on the folded window unfolds it, and gone again folds it', () => {
  const { tell, talk, due, called } = begun()
  const points = (is: boolean) => {
    tell({ kind: 'pointed', is })
    run(due)
  }
  // On its way past it changes nothing.
  tell({ kind: 'pointed', is: true })
  tell({ kind: 'pointed', is: false })
  run(due)
  expect(called).toEqual([])
  points(true)
  expect(called).toEqual(['open null unasked'])
  tell(opened(MAIL, 1, null, false))
  expect(talk.state().by).toBe('pointer')
  points(false)
  expect(talk.state().stage).toBe('gone')
  run(due)
  // Something was done in it: it is the person's.
  points(true)
  tell(opened(MAIL, 2, null, false))
  talk.coming.stay()
  points(false)
  expect([talk.state().stage, talk.state().by]).toEqual(['open', 'person'])
})
