/**
 * A mouse's wheel in a narrow window whose page has just taken a trackpad's swipe: the glide the
 * system plays after the swipe is the page's still, and an upright turn is the list's again.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { watchFinger } from '../src/lib/finger.ts'
import { openPage } from './support/page.ts'

let page: ReturnType<typeof openPage>
let stop: () => void

/** One turn of the wheel over the page; whether the page kept it from the browser. */
const turn = (deltaX: number, deltaY: number): boolean => {
  const how = { bubbles: true, cancelable: true, clientX: 200, clientY: 300, deltaX, deltaY }
  const event = new page.WheelEvent('wheel', how)
  page.document.body.dispatchEvent(event)
  return event.defaultPrevented
}
/** What the Mac's window tells of the fingers, heard by the page before its next turn. */
const fingers = async (told: 'down' | 'up') => {
  document.documentElement.dataset['trackpad'] = told
  await Promise.resolve()
}

beforeEach(() => {
  page = openPage()
  Object.assign(globalThis, { innerWidth: 400 })
  // A part that takes every push that goes sideways, as the drawer does.
  let from = 0
  stop = watchFinger(document, {
    down: ({ x }) => {
      from = x
      return true
    },
    move: ({ x }) => x !== from,
    lift: () => undefined,
    lost: () => undefined,
  })
})
afterEach(() => {
  stop()
  page.close()
  Reflect.deleteProperty(globalThis, 'innerWidth')
})

test('after a swipe the page took, the glide is kept and a wheel scrolls the list', async () => {
  await fingers('down')
  expect([turn(20, 0), turn(40, 0), turn(30, 2)]).toEqual([true, true, true])
  await fingers('up')
  expect([turn(18, 1), turn(6, 0)]).toEqual([true, true])
  expect([turn(0, 120), turn(0, 120), turn(1, -120)]).toEqual([false, false, false])
})
