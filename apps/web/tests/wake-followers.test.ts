/**
 * What each moment of the page asks of each follower of its return (`src/host/lifecycle.ts`): one
 * list of moments, heard by what tries again (`followWake`) and by what doubts its connections
 * (`followDoubt`). The window focused may ask less than the others: the account's computers are
 * read again then, and the request they are held by goes on.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { followDoubt, followWake } from '../src/host/lifecycle.ts'

let page: Window
let shown: 'visible' | 'hidden'

beforeEach(() => {
  page = new Window({ url: 'http://127.0.0.1:5312/' })
  shown = 'visible'
  Object.defineProperty(page.document, 'visibilityState', { get: () => shown })
})

afterEach(() => page.happyDOM.close())

const host = () => page as unknown as globalThis.Window

const pageshow = (persisted: boolean) => () => {
  const event = new page.Event('pageshow')
  Object.defineProperty(event, 'persisted', { value: persisted })
  page.dispatchEvent(event)
}

const visibility = (state: typeof shown) => () => {
  shown = state
  page.document.dispatchEvent(new page.Event('visibilitychange'))
}

/** Each moment, and who is asked by it: the follower's own call, focus's, or nobody. */
const MOMENTS: readonly (readonly [string, () => void, 'again' | 'focused' | null])[] = [
  ['the network back', () => page.dispatchEvent(new page.Event('online')), 'again'],
  ['the network gone', () => page.dispatchEvent(new page.Event('offline')), null],
  ['the window focused', () => page.dispatchEvent(new page.Event('focus')), 'focused'],
  ['the first load', pageshow(false), null],
  ['back from the cache', pageshow(true), 'again'],
  ['hidden', visibility('hidden'), null],
  ['shown again', visibility('visible'), 'again'],
  ['thawed', () => page.document.dispatchEvent(new page.Event('resume')), 'again'],
]

for (const [name, happen, asks] of MOMENTS)
  test(`${name}: ${asks ?? 'nobody'} is asked`, () => {
    const heard: string[] = []
    const stops = [
      followDoubt(host(), { wake: () => heard.push('doubt') }),
      followWake(host(), () => heard.push('wake')),
      followWake(
        host(),
        () => heard.push('again'),
        () => heard.push('focused'),
      ),
    ]
    happen()
    // In the order they were made to listen.
    expect(heard).toEqual(asks === null ? [] : ['doubt', 'wake', asks])
    for (const stop of stops) stop()
    happen()
    expect(heard).toHaveLength(asks === null ? 0 : 3)
  })

test('a doubt says how the network stands before it asks the connections', () => {
  const heard: string[] = []
  followDoubt(host(), {
    network: (on) => heard.push(`network ${String(on)}`),
    wake: () => heard.push('wake'),
  })
  page.dispatchEvent(new page.Event('focus'))
  expect(heard).toEqual([`network ${String(page.navigator.onLine)}`, 'wake'])
})
