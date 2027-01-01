/**
 * A question the small window shows is not said by the system's notice too, one it does not show is after
 * a moment, and what was shown there once is not said again; an answer is quiet only where its chat
 * is shown, and with the small window off nothing changes.
 */
import { expect, test } from 'bun:test'

import type { WaitingNotice } from '../src/workspace/notification-policy.ts'
import { Quieted } from '../src/workspace/shown-elsewhere.ts'

const ask = (id: string): WaitingNotice => ({
  key: 'chat:s1:ask',
  title: 'Fix the cart',
  body: 'Run the tests?',
  category: 'ask',
  ask: id,
})
const REPLY: WaitingNotice = { key: 'chat:s1:reply', title: 'Fix the cart', body: 'Finished' }
const TERMINAL: WaitingNotice = { key: 'terminal:t1:said', title: 'bun dev', body: 'Needs you' }

function small(on = true) {
  const shown = new Set<string>()
  const due: (() => void)[] = []
  let again = 0
  const quieted = new Quieted(
    { on: () => on, has: (chat) => shown.has(chat), follow: () => () => undefined },
    () => void (again += 1),
    (run) => {
      due.push(run)
      return () => void due.splice(due.indexOf(run), 1)
    },
  )
  const isQuiet = (...now: WaitingNotice[]) => quieted.mark(now).map(({ quiet }) => quiet === true)
  return { shown, due, isQuiet, asked: () => again }
}

test('a question waits a moment for the small window, and is said aloud where it does not come there', () => {
  const { due, isQuiet, asked } = small()
  expect(isQuiet(ask('a1'))).toEqual([true])
  expect(isQuiet(ask('a1'))).toEqual([true])
  expect(due).toHaveLength(1)
  due[0]?.()
  expect(asked()).toBe(1)
  expect(isQuiet(ask('a1'))).toEqual([false])
})

test('one the small window shows stays quiet, also as the small window is put away; the next one is another', () => {
  const { shown, due, isQuiet } = small()
  isQuiet(ask('a1'))
  shown.add('s1')
  expect(isQuiet(ask('a1'))).toEqual([true])
  expect(due).toHaveLength(0)
  shown.clear()
  expect(isQuiet(ask('a1'))).toEqual([true])
  expect(due).toHaveLength(0)
  isQuiet(ask('a2'))
  due[0]?.()
  expect(isQuiet(ask('a2'))).toEqual([false])
})

test('an answer is quiet where its chat is shown, and is said at once where not', () => {
  const { shown, due, isQuiet } = small()
  expect(isQuiet(REPLY, TERMINAL)).toEqual([false, false])
  shown.add('s1')
  expect(isQuiet(REPLY, TERMINAL)).toEqual([true, false])
  expect(due).toHaveLength(0)
})

test('what no longer waits is waited for no more, and with the small window off all is said', () => {
  const { due, isQuiet } = small()
  isQuiet(ask('a1'))
  isQuiet()
  expect(due).toHaveLength(0)
  expect(small(false).isQuiet(ask('a1'))).toEqual([false])
})
