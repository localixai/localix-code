/**
 * The page's moments to doubt its connections (TERM-150, finding 21): shown again, the network
 * back, thawed, or brought back from the browser's cache; each asks every machine's connection
 * to prove it is alive. Hidden, or a page shown from nowhere but its first load, asks nothing.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { followDoubt, followWake } from '../src/host/lifecycle.ts'

let page: Window
let woke = 0
let stop: () => void = () => undefined

beforeEach(() => {
  page = new Window({ url: 'http://127.0.0.1:5312/' })
  woke = 0
  stop = followDoubt(page as unknown as globalThis.Window, { wake: () => (woke += 1) })
})

afterEach(async () => {
  stop()
  await page.happyDOM.close()
})

const showing = (state: 'visible' | 'hidden') => {
  Object.defineProperty(page.document, 'visibilityState', { configurable: true, get: () => state })
  page.document.dispatchEvent(new page.Event('visibilitychange'))
}

test('shown again after hidden, the connections are doubted; hidden, they are not', () => {
  showing('hidden')
  expect(woke).toBe(0)
  showing('visible')
  expect(woke).toBe(1)
})

test('the network back and the page thawed doubt them too', () => {
  page.dispatchEvent(new page.Event('online'))
  page.document.dispatchEvent(new page.Event('resume'))
  expect(woke).toBe(2)
})

/** The page shown from the browser's cache (`persisted`), or on its first load. */
const shown = (persisted: boolean) => {
  const event = new page.Event('pageshow') as unknown as { persisted: boolean }
  Object.defineProperty(event, 'persisted', { value: persisted })
  page.dispatchEvent(event as never)
}

test('a page brought back from the cache doubts them; its first load does not', () => {
  shown(false)
  expect(woke).toBe(0)
  shown(true)
  expect(woke).toBe(1)
})

test('stopped, nothing is heard', () => {
  stop()
  page.dispatchEvent(new page.Event('online'))
  expect(woke).toBe(0)
})

test('followWake also hears resume and persisted pageshow', () => {
  let wakeCount = 0
  const stopWake = followWake(page as unknown as globalThis.Window, () => (wakeCount += 1))
  page.document.dispatchEvent(new page.Event('resume'))
  shown(false)
  shown(true)
  expect(wakeCount).toBe(2)
  stopWake()
  page.document.dispatchEvent(new page.Event('resume'))
  expect(wakeCount).toBe(2)
})
